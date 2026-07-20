import { Injectable, Logger } from '@nestjs/common';
import { HumanMessage } from '@langchain/core/messages';
import { AirportsService } from '../airports/airports.service';
import { GeminiProvider } from './llm/gemini.provider';
import { formatTripOptionsSummary } from '../trip-planner/trip-planner.formatter';
import {
  formatLocalizedPrice,
  getLanguageName,
  getTripFormatterLabels,
  resolveLocale,
} from '../trip-planner/trip-planner.labels';
import type { SearchTripItinerariesResult } from '../trip-planner/trip-planner.types';

export type TripPlannerToolPayload = {
  kind: 'trip_planner_result';
  summary: string;
  result: SearchTripItinerariesResult;
  query: {
    originAirport: string;
    tripStartDate?: string;
    tripEndDate?: string;
    outboundDate?: string;
    returnDate?: string;
    maxBudget: number;
    budgetCurrency?: string;
    locale?: string;
  };
};

type DestinationInfo = {
  city: string;
  countryCode: string;
};

@Injectable()
export class TripSummaryEnricherService {
  private readonly logger = new Logger(TripSummaryEnricherService.name);

  constructor(
    private readonly geminiProvider: GeminiProvider,
    private readonly airportsService: AirportsService,
  ) {}

  async enrich(
    payload: TripPlannerToolPayload,
    localeOverride?: string,
  ): Promise<string> {
    const { result, query } = payload;
    const locale = resolveLocale(localeOverride ?? query.locale);

    if (!result.found || result.options.length === 0) {
      return result.message ?? payload.summary;
    }

    const iataCodes = result.options.map((option) => option.destinationIata);
    const destinations = await this.resolveDestinations(iataCodes);
    const cityNames = Object.fromEntries(
      iataCodes.map((iata) => [iata, destinations[iata].city]),
    );
    const descriptions = await this.generateDescriptions(destinations, locale);
    const intro = this.buildIntro(query, locale, result.appliedFlexDays);
    const body = formatTripOptionsSummary(
      result.options,
      cityNames,
      descriptions,
      locale,
    );

    return `${intro}\n\n${body}`;
  }

  private buildIntro(
    query: TripPlannerToolPayload['query'],
    locale: string,
    appliedFlexDays?: number,
  ): string {
    const labels = getTripFormatterLabels(locale);
    const currency = (query.budgetCurrency ?? 'PLN').toUpperCase();
    const tripStart = query.tripStartDate ?? query.outboundDate ?? '';
    const tripEnd = query.tripEndDate ?? query.returnDate ?? '';

    const intro = labels.intro({
      origin: query.originAirport.toUpperCase(),
      tripStart,
      tripEnd,
      budgetFormatted: formatLocalizedPrice(query.maxBudget, currency, locale),
    });

    if (appliedFlexDays != null) {
      return `${intro} ${labels.relaxedDatesNote(appliedFlexDays)}`;
    }

    return intro;
  }

  private async resolveDestinations(
    iataCodes: string[],
  ): Promise<Record<string, DestinationInfo>> {
    const destinations: Record<string, DestinationInfo> = {};

    for (const iata of iataCodes) {
      const airport = await this.airportsService.findByIataCode(iata);

      destinations[iata] = {
        city: this.formatCityName(
          airport?.municipality ?? airport?.name ?? iata,
        ),
        countryCode: airport?.isoCountry ?? '',
      };
    }

    return destinations;
  }

  private formatCityName(value: string): string {
    return value.replace(/\s*\([^)]*\)\s*$/, '').trim();
  }

  private async generateDescriptions(
    destinations: Record<string, DestinationInfo>,
    locale: string,
  ): Promise<Record<string, string>> {
    const iataCodes = Object.keys(destinations);
    const languageName = getLanguageName(locale);
    const destinationList = iataCodes
      .map((iata) => {
        const info = destinations[iata];
        const country = info.countryCode ? `, ${info.countryCode}` : '';

        return `${iata}=${info.city}${country}`;
      })
      .join('; ');

    try {
      const model = this.geminiProvider.createModel();
      const response = await model.invoke([
        new HumanMessage(
          `Air destinations (IATA=city,country): ${destinationList}. Write one short sentence in ${languageName} (max 15 words) inviting a weekend trip in August for each IATA. Use only the provided cities and countries — do not guess other locations. Reply with JSON only: { "IATA": "sentence" }.`,
        ),
      ]);

      const text = this.extractText(response.content);
      const jsonMatch = text.match(/\{[\s\S]*\}/);

      if (!jsonMatch) {
        return {};
      }

      const parsed = JSON.parse(jsonMatch[0]) as Record<string, string>;

      return Object.fromEntries(
        iataCodes
          .filter((iata) => typeof parsed[iata] === 'string')
          .map((iata) => [iata, parsed[iata].trim()]),
      );
    } catch (error) {
      this.logger.warn(
        `Failed to generate trip descriptions: ${error instanceof Error ? error.message : error}`,
      );

      return {};
    }
  }

  private extractText(content: unknown): string {
    if (typeof content === 'string') {
      return content;
    }

    if (Array.isArray(content)) {
      return content
        .map((part) => {
          if (typeof part === 'string') {
            return part;
          }

          if (part && typeof part === 'object' && 'text' in part) {
            const text = (part as { text?: unknown }).text;
            return typeof text === 'string' ? text : '';
          }

          return '';
        })
        .join('');
    }

    return '';
  }
}

export function buildTripSearchKey(
  query: TripPlannerToolPayload['query'],
): string {
  const tripStart = query.tripStartDate ?? query.outboundDate ?? '';
  const tripEnd = query.tripEndDate ?? query.returnDate ?? '';

  return [
    query.originAirport.toUpperCase(),
    tripStart,
    tripEnd,
    String(query.maxBudget),
    (query.budgetCurrency ?? 'PLN').toUpperCase(),
  ].join('|');
}

export function parseTripPlannerToolOutput(
  output: string,
): TripPlannerToolPayload | null {
  try {
    const parsed = JSON.parse(output) as TripPlannerToolPayload;

    if (parsed?.kind === 'trip_planner_result' && parsed.result) {
      return parsed;
    }
  } catch {
    return null;
  }

  return null;
}
