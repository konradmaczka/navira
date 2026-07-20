import { Injectable } from '@nestjs/common';
import { AirportsService } from '../airports/airports.service';
import { FlightsQueryService } from '../flights/flights-query.service';
import type { FlightSegment } from '../flights/flights-query.service';
import { DESTINATION_REGION_COUNTRY_CODES } from './destination-regions';
import type { DestinationRegion } from './destination-regions';
import {
  expandOutboundDates,
  expandReturnDates,
  formatIsoDate,
  getPreviousDayDate,
  isDateBefore,
  parsePlannerDate,
} from './trip-planner.dates';
import { resolveLocale } from './trip-planner.labels';
import { formatTripOptionsSummary } from './trip-planner.formatter';
import type {
  SearchTripItinerariesQuery,
  SearchTripItinerariesResult,
  TripPlannerItinerary,
  TripPlannerLeg,
  TripPlannerOption,
} from './trip-planner.types';

const FX_TO_PLN: Record<string, number> = {
  PLN: 1,
  EUR: 4.28,
  GBP: 4.92,
  CZK: 0.17,
  SEK: 0.38,
  NOK: 0.36,
  DKK: 0.57,
  CHF: 4.55,
  HUF: 0.011,
  MAD: 0.39,
};

type PlannerParams = {
  preferredOutboundDate: string;
  preferredReturnDate: string;
  outboundDates: string[];
  returnDates: string[];
  maxBudget: number;
  budgetCurrency: string;
  maxStops: number;
  minLayoverMinutes: number;
  maxResults: number;
  destinationRegion?: DestinationRegion;
  excludeDestinationAirports: string[];
  locale: string;
};

type OneWaySearchOptions = {
  minDepartureTime?: string;
};

@Injectable()
export class TripPlannerService {
  private readonly departureCache = new Map<string, FlightSegment[]>();
  private readonly iataCodesByCountryCache = new Map<string, Set<string>>();

  constructor(
    private readonly flightsQuery: FlightsQueryService,
    private readonly airportsService: AirportsService,
  ) {}

  async searchItineraries(
    query: SearchTripItinerariesQuery,
  ): Promise<SearchTripItinerariesResult> {
    if (query.destinationAirport) {
      return this.runSearch(query);
    }

    const baseFlex = Math.max(
      query.outboundFlexDays ?? 2,
      query.returnFlexDays ?? 2,
    );
    const flexLevels = [baseFlex];
    const hasExcludes = (query.excludeDestinationAirports?.length ?? 0) > 0;

    if (hasExcludes) {
      for (const flex of [3, 5]) {
        if (flex > baseFlex) {
          flexLevels.push(flex);
        }
      }
    }

    let lastResult: SearchTripItinerariesResult | null = null;

    for (const flex of flexLevels) {
      const result = await this.runSearch({
        ...query,
        outboundFlexDays: flex,
        returnFlexDays: flex,
      });

      lastResult = result;

      if (result.found) {
        return flex > baseFlex ? { ...result, appliedFlexDays: flex } : result;
      }
    }

    return lastResult!;
  }

  private async runSearch(
    query: SearchTripItinerariesQuery,
  ): Promise<SearchTripItinerariesResult> {
    const origin = query.originAirport.toUpperCase();
    const params = this.normalizeParams(query);

    this.departureCache.clear();

    if (query.destinationAirport) {
      return this.searchForDestination(
        origin,
        query.destinationAirport.toUpperCase(),
        params,
      );
    }

    return this.searchAcrossDestinations(origin, params);
  }

  private async searchForDestination(
    origin: string,
    destination: string,
    params: PlannerParams,
  ): Promise<SearchTripItinerariesResult> {
    const options = await this.collectOptionsForDestination(
      origin,
      destination,
      params,
    );

    if (options.length === 0) {
      return {
        found: false,
        options: [],
        searchedOutboundDates: params.outboundDates,
        searchedReturnDates: params.returnDates,
        message: `No round-trip options from ${origin} to ${destination} within the flexible date window (outbound: ${params.outboundDates.join(', ')}, return: ${params.returnDates.join(', ')}) and budget ${params.maxBudget} ${params.budgetCurrency}.`,
      };
    }

    return this.finalizeResult(
      {
        found: true,
        options: options.slice(0, params.maxResults),
        searchedOutboundDates: params.outboundDates,
        searchedReturnDates: params.returnDates,
      },
      params.locale,
    );
  }

  private async searchAcrossDestinations(
    origin: string,
    params: PlannerParams,
  ): Promise<SearchTripItinerariesResult> {
    const reachable = new Set<string>();

    for (const outboundDate of params.outboundDates) {
      const dayReachable = await this.findReachableAirports(
        origin,
        outboundDate,
        params.maxStops,
      );

      dayReachable.forEach((airport) => reachable.add(airport));
    }

    let candidates = [...reachable].filter((airport) => airport !== origin);

    if (params.excludeDestinationAirports.length > 0) {
      const excluded = new Set(params.excludeDestinationAirports);
      candidates = candidates.filter((airport) => !excluded.has(airport));
    }

    if (params.destinationRegion) {
      const regionIataCodes = await this.getIataCodesForCountries([
        ...DESTINATION_REGION_COUNTRY_CODES[params.destinationRegion],
      ]);
      candidates = candidates.filter((airport) => regionIataCodes.has(airport));
    }

    const options: TripPlannerOption[] = [];

    for (const destination of candidates) {
      const destinationOptions = await this.collectOptionsForDestination(
        origin,
        destination,
        params,
      );

      if (destinationOptions.length > 0) {
        options.push(destinationOptions[0]);
      }
    }

    options.sort((left, right) => left.totalPrice - right.totalPrice);

    if (options.length === 0) {
      const excludedHint =
        params.excludeDestinationAirports.length > 0
          ? ' excluding already suggested destinations'
          : '';

      return {
        found: false,
        options: [],
        destinationsSearched: candidates.length,
        searchedOutboundDates: params.outboundDates,
        searchedReturnDates: params.returnDates,
        message: `No round-trip options${excludedHint} within the flexible date window (outbound: ${params.outboundDates.join(', ')}, return: ${params.returnDates.join(', ')}) and budget ${params.maxBudget} ${params.budgetCurrency}.`,
      };
    }

    return this.finalizeResult(
      {
        found: true,
        options: options.slice(0, params.maxResults),
        destinationsSearched: candidates.length,
        searchedOutboundDates: params.outboundDates,
        searchedReturnDates: params.returnDates,
      },
      params.locale,
    );
  }

  private async collectOptionsForDestination(
    origin: string,
    destination: string,
    params: PlannerParams,
  ): Promise<TripPlannerOption[]> {
    const options: TripPlannerOption[] = [];
    const previousDayOutbound = getPreviousDayDate(
      params.preferredOutboundDate,
    );

    for (const outboundDate of params.outboundDates) {
      for (const returnDate of params.returnDates) {
        if (!isDateBefore(outboundDate, returnDate)) {
          continue;
        }

        const eveningOutboundOnly =
          previousDayOutbound != null && outboundDate === previousDayOutbound;

        const dayOptions = await this.buildRoundTripOptions(
          origin,
          destination,
          outboundDate,
          returnDate,
          params,
          eveningOutboundOnly ? { minDepartureTime: '17:00' } : undefined,
        );

        options.push(...dayOptions);
      }
    }

    options.sort((left, right) => left.totalPrice - right.totalPrice);

    return options;
  }

  private finalizeResult(
    result: SearchTripItinerariesResult,
    locale: string,
  ): SearchTripItinerariesResult {
    if (!result.found || result.options.length === 0) {
      return result;
    }

    return {
      ...result,
      summary: formatTripOptionsSummary(result.options, {}, {}, locale),
    };
  }

  private async buildRoundTripOptions(
    origin: string,
    destination: string,
    outboundDate: string,
    returnDate: string,
    params: PlannerParams,
    oneWayOptions?: OneWaySearchOptions,
  ): Promise<TripPlannerOption[]> {
    const outboundOptions = await this.findOneWayItineraries(
      origin,
      destination,
      outboundDate,
      params.maxStops,
      params.minLayoverMinutes,
      oneWayOptions,
    );
    const returnOptions = await this.findOneWayItineraries(
      destination,
      origin,
      returnDate,
      params.maxStops,
      params.minLayoverMinutes,
    );

    if (outboundOptions.length === 0 || returnOptions.length === 0) {
      return [];
    }

    const options: TripPlannerOption[] = [];

    for (const outbound of outboundOptions) {
      for (const returnTrip of returnOptions) {
        const outboundTotal = this.sumInBudgetCurrency(
          outbound.legs,
          params.budgetCurrency,
        );
        const returnTotal = this.sumInBudgetCurrency(
          returnTrip.legs,
          params.budgetCurrency,
        );

        if (outboundTotal == null || returnTotal == null) {
          continue;
        }

        const totalPrice = outboundTotal + returnTotal;

        if (totalPrice > params.maxBudget) {
          continue;
        }

        options.push({
          destinationIata: destination,
          outboundDate,
          returnDate,
          outbound,
          return: returnTrip,
          totalPrice: this.roundPrice(totalPrice),
          budgetCurrency: params.budgetCurrency,
        });
      }
    }

    options.sort((left, right) => left.totalPrice - right.totalPrice);

    return options;
  }

  private async findReachableAirports(
    origin: string,
    date: string,
    maxStops: number,
  ): Promise<Set<string>> {
    const reachable = new Set<string>();

    const visit = async (
      currentAirport: string,
      stopsUsed: number,
    ): Promise<void> => {
      const departures = await this.getDepartures(currentAirport, date);

      for (const flight of departures) {
        const destination = flight.destinationIata?.toUpperCase();

        if (!destination || destination === origin) {
          continue;
        }

        if (!reachable.has(destination)) {
          reachable.add(destination);
        }

        if (stopsUsed < maxStops) {
          await visit(destination, stopsUsed + 1);
        }
      }
    };

    await visit(origin, 0);

    return reachable;
  }

  private async findOneWayItineraries(
    origin: string,
    destination: string,
    date: string,
    maxStops: number,
    minLayoverMinutes: number,
    searchOptions: OneWaySearchOptions = {},
  ): Promise<TripPlannerItinerary[]> {
    const results: TripPlannerItinerary[] = [];
    const minLayoverMs = minLayoverMinutes * 60_000;

    const visit = async (
      currentAirport: string,
      legs: TripPlannerLeg[],
      previousArrival: Date | null,
      stopsUsed: number,
    ): Promise<void> => {
      const departures = await this.getDepartures(currentAirport, date);

      for (const flight of departures) {
        const flightDestination = flight.destinationIata?.toUpperCase();

        if (!flightDestination) {
          continue;
        }

        if (
          legs.length === 0 &&
          searchOptions.minDepartureTime &&
          flight.scheduledTime < searchOptions.minDepartureTime
        ) {
          continue;
        }

        if (previousArrival) {
          const layoverMs =
            flight.departureDatetime.getTime() - previousArrival.getTime();

          if (layoverMs < minLayoverMs) {
            continue;
          }
        }

        const leg = this.toLeg(
          flight,
          previousArrival
            ? Math.round(
                (flight.departureDatetime.getTime() -
                  previousArrival.getTime()) /
                  60_000,
              )
            : null,
        );
        const nextLegs = [...legs, leg];

        if (flightDestination === destination) {
          results.push(this.buildItinerary(nextLegs));
          continue;
        }

        if (stopsUsed < maxStops) {
          await visit(
            flightDestination,
            nextLegs,
            flight.arrivalDatetime,
            stopsUsed + 1,
          );
        }
      }
    };

    await visit(origin, [], null, 0);

    results.sort((left, right) => {
      const leftPrice = this.sumLegPrices(left.legs);
      const rightPrice = this.sumLegPrices(right.legs);

      if (leftPrice == null && rightPrice == null) {
        return left.stops - right.stops;
      }

      if (leftPrice == null) {
        return 1;
      }

      if (rightPrice == null) {
        return -1;
      }

      if (leftPrice !== rightPrice) {
        return leftPrice - rightPrice;
      }

      return left.stops - right.stops;
    });

    return results;
  }

  private async getDepartures(
    airport: string,
    date: string,
  ): Promise<FlightSegment[]> {
    const cacheKey = `${airport}:${date}`;

    if (this.departureCache.has(cacheKey)) {
      return this.departureCache.get(cacheKey)!;
    }

    const departures = await this.flightsQuery.getDeparturesOnDate(
      airport,
      date,
    );
    this.departureCache.set(cacheKey, departures);

    return departures;
  }

  private async getIataCodesForCountries(
    countryCodes: string[],
  ): Promise<Set<string>> {
    const cacheKey = [...countryCodes].sort().join(',');

    const cached = this.iataCodesByCountryCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const iataCodes =
      await this.airportsService.getIataCodesInCountries(countryCodes);
    this.iataCodesByCountryCache.set(cacheKey, iataCodes);

    return iataCodes;
  }

  private normalizeParams(query: SearchTripItinerariesQuery): PlannerParams {
    const preferredOutboundDate =
      query.tripStartDate ?? query.outboundDate ?? '';
    const preferredReturnDate = query.tripEndDate ?? query.returnDate ?? '';
    const outboundFlexDays = query.outboundFlexDays ?? 2;
    const returnFlexDays = query.returnFlexDays ?? 2;

    if (!preferredOutboundDate || !preferredReturnDate) {
      throw new Error(
        'tripStartDate/tripEndDate or outboundDate/returnDate are required',
      );
    }

    if (
      !parsePlannerDate(preferredOutboundDate) ||
      !parsePlannerDate(preferredReturnDate)
    ) {
      throw new Error('Invalid trip dates');
    }

    const normalizedOutbound = formatIsoDate(
      parsePlannerDate(preferredOutboundDate)!,
    );
    const normalizedReturn = formatIsoDate(
      parsePlannerDate(preferredReturnDate)!,
    );

    return {
      preferredOutboundDate: normalizedOutbound,
      preferredReturnDate: normalizedReturn,
      outboundDates: expandOutboundDates(normalizedOutbound, outboundFlexDays),
      returnDates: expandReturnDates(normalizedReturn, returnFlexDays),
      maxBudget: query.maxBudget,
      budgetCurrency: (query.budgetCurrency ?? 'PLN').toUpperCase(),
      maxStops: query.maxStops ?? 2,
      minLayoverMinutes: query.minLayoverMinutes ?? 40,
      maxResults: query.maxResults ?? 5,
      destinationRegion: query.destinationRegion,
      excludeDestinationAirports: [
        ...new Set(
          (query.excludeDestinationAirports ?? []).map((code) =>
            code.toUpperCase(),
          ),
        ),
      ],
      locale: resolveLocale(query.locale),
    };
  }

  private toLeg(
    flight: FlightSegment,
    layoverMinutes: number | null,
  ): TripPlannerLeg {
    return {
      flightNo: flight.flightNo,
      originIata: flight.originIata,
      destinationIata: flight.destinationIata!,
      scheduledDate: flight.scheduledDate,
      scheduledTime: flight.scheduledTime,
      arrivalTime: this.formatLocalTime(flight.arrivalDatetime),
      departureDatetime: flight.departureDatetime.toISOString(),
      arrivalDatetime: flight.arrivalDatetime.toISOString(),
      layoverMinutes,
      price: flight.price,
      currency: flight.currency,
    };
  }

  private formatLocalTime(date: Date): string {
    return date.toLocaleTimeString('pl-PL', {
      timeZone: 'Europe/Warsaw',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  private buildItinerary(legs: TripPlannerLeg[]): TripPlannerItinerary {
    const currencies = [
      ...new Set(legs.map((leg) => leg.currency).filter(Boolean)),
    ] as string[];

    return {
      legs,
      stops: Math.max(0, legs.length - 1),
      totalPrice: currencies.length === 1 ? this.sumLegPrices(legs) : null,
      currencies,
    };
  }

  private sumLegPrices(legs: TripPlannerLeg[]): number | null {
    let total = 0;

    for (const leg of legs) {
      if (leg.price == null) {
        return null;
      }

      total += leg.price;
    }

    return this.roundPrice(total);
  }

  private sumInBudgetCurrency(
    legs: TripPlannerLeg[],
    budgetCurrency: string,
  ): number | null {
    let total = 0;

    for (const leg of legs) {
      if (leg.price == null || !leg.currency) {
        return null;
      }

      const converted = this.convertCurrency(
        leg.price,
        leg.currency,
        budgetCurrency,
      );

      if (converted == null) {
        return null;
      }

      total += converted;
    }

    return this.roundPrice(total);
  }

  private convertCurrency(
    amount: number,
    fromCurrency: string,
    toCurrency: string,
  ): number | null {
    const from = fromCurrency.toUpperCase();
    const to = toCurrency.toUpperCase();

    if (from === to) {
      return amount;
    }

    const fromRate = FX_TO_PLN[from];
    const toRate = FX_TO_PLN[to];

    if (fromRate == null || toRate == null) {
      return null;
    }

    return (amount * fromRate) / toRate;
  }

  private roundPrice(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
