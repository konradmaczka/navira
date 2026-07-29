import { Injectable } from '@nestjs/common';
import { tool } from '@langchain/core/tools';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { z } from 'zod';
import { AirportsService } from '../../airports/airports.service';
import { FlightsQueryService } from '../../flights/flights-query.service';
import { RouteService } from '../../routing/route.service';
import { TripPlannerService } from '../../trip-planner/trip-planner.service';
import { ToursQueryService } from '../../tours/tours-query.service';
import { DESTINATION_REGIONS } from '../../trip-planner/destination-regions';
import { getTripPlannerRequestExcludes } from '../../trip-planner/trip-planner-request.context';

@Injectable()
export class ChatToolsFactory {
  constructor(
    private readonly airportsService: AirportsService,
    private readonly flightsQueryService: FlightsQueryService,
    private readonly routeService: RouteService,
    private readonly tripPlannerService: TripPlannerService,
    private readonly toursQueryService: ToursQueryService,
  ) {}

  createTools(): StructuredToolInterface[] {
    return [
      ...this.createAirportsTools(),
      ...this.createFlightsTools(),
      ...this.createRoutingTools(),
      ...this.createGeneralTools(),
    ];
  }

  createAirportsTools(): StructuredToolInterface[] {
    return [
      tool(
        async ({ query, country, iataOnly, scheduledOnly, limit }) => {
          const airports = await this.airportsService.findAll({
            query,
            country,
            iataOnly,
            scheduledOnly,
            limit: limit ?? 15,
          });

          return JSON.stringify(airports);
        },
        {
          name: 'search_airports',
          description:
            'Search airports in the Urloper database by name, IATA code, municipality, or ident. Use for locating airports and getting coordinates.',
          schema: z.object({
            query: z
              .string()
              .optional()
              .describe('Airport name, city, IATA code, or ident'),
            country: z
              .string()
              .optional()
              .describe('ISO country code, e.g. PL, DE'),
            iataOnly: z
              .boolean()
              .optional()
              .describe('Return only airports with IATA code'),
            scheduledOnly: z
              .boolean()
              .optional()
              .describe('Return only airports with scheduled service'),
            limit: z.number().optional().describe('Max results, default 15'),
          }),
        },
      ),
    ];
  }

  createFlightsTools(): StructuredToolInterface[] {
    return [
      tool(
        async ({
          sourceAirport,
          destinationIata,
          scheduledDateFrom,
          scheduledDateTo,
          scheduledTimeFrom,
          scheduledTimeTo,
          flightNo,
          limit,
        }) => {
          const hasDateRange = Boolean(scheduledDateFrom && scheduledDateTo);
          const flights = await this.flightsQueryService.search({
            sourceAirport,
            destinationIata,
            scheduledDateFrom,
            scheduledDateTo,
            scheduledTimeFrom,
            scheduledTimeTo,
            flightNo,
            limit: limit ?? (hasDateRange ? undefined : 100),
          });

          return JSON.stringify(flights);
        },
        {
          name: 'search_flights',
          description:
            'Search scraped flights in Postgres. Returns flightNo, scheduledDate, scheduledTime, destinationIata, price, currency. Dates accept YYYY-MM-DD or DD/MM/YYYY.',
          schema: z.object({
            sourceAirport: z
              .array(z.string())
              .optional()
              .describe('Scraped airport IATA codes, e.g. ["KRK", "WAW"]'),
            destinationIata: z
              .string()
              .optional()
              .describe('Destination airport IATA'),
            scheduledDateFrom: z
              .string()
              .optional()
              .describe('Earliest flight date (gte), YYYY-MM-DD or DD/MM/YYYY'),
            scheduledDateTo: z
              .string()
              .optional()
              .describe('Latest flight date (lte), YYYY-MM-DD or DD/MM/YYYY'),
            scheduledTimeFrom: z
              .string()
              .optional()
              .describe('Earliest departure time HH:MM'),
            scheduledTimeTo: z
              .string()
              .optional()
              .describe('Latest departure time HH:MM'),
            flightNo: z.string().optional().describe('Flight number'),
            limit: z
              .number()
              .optional()
              .describe(
                'Max results. Omit when querying a full date range to return all matches.',
              ),
          }),
        },
      ),
    ];
  }

  createRoutingTools(): StructuredToolInterface[] {
    return [
      tool(
        async ({ originIata, destinationIata, maxStops }) => {
          const route = await this.routeService.findRoute(
            originIata,
            destinationIata,
            maxStops ?? 3,
          );

          return JSON.stringify(route);
        },
        {
          name: 'find_route',
          description:
            'Find the shortest flight route between two IATA airports using the flight graph (minimum number of stops).',
          schema: z.object({
            originIata: z.string().describe('Origin airport IATA code'),
            destinationIata: z
              .string()
              .describe('Destination airport IATA code'),
            maxStops: z
              .number()
              .optional()
              .describe('Maximum number of stops, default 3'),
          }),
        },
      ),
    ];
  }

  createToursTools(): StructuredToolInterface[] {
    return [
      tool(
        async ({
          provider,
          destinationCountry,
          destinationRegion,
          departureAirport,
          departureDateFrom,
          departureDateTo,
          priceMin,
          priceMax,
          mealType,
          limit,
        }) => {
          const tours = await this.toursQueryService.search({
            provider,
            destinationCountry,
            destinationRegion,
            departureAirport,
            departureDateFrom,
            departureDateTo,
            priceMin,
            priceMax,
            mealType,
            limit: limit ?? 50,
          });

          return JSON.stringify(tours);
        },
        {
          name: 'search_tours',
          description:
            'Search scraped tour offers from Rainbow, Itaka, TUI, Dustride, and Solisci. Returns title, destination, dates, price per person, meal type, hotel rating, and offer URL.',
          schema: z.object({
            provider: z
              .array(z.enum(['rainbow', 'itaka', 'tui', 'dustride', 'solisci']))
              .optional()
              .describe('Tour operators to include'),
            destinationCountry: z
              .string()
              .optional()
              .describe('Destination country, e.g. Turcja, turcja, Egipt'),
            destinationRegion: z
              .string()
              .optional()
              .describe('Destination region, e.g. Antalya, Side'),
            departureAirport: z
              .string()
              .optional()
              .describe('Departure airport or city, e.g. Kraków, KRK'),
            departureDateFrom: z
              .string()
              .optional()
              .describe('Earliest departure date, YYYY-MM-DD or DD.MM.YYYY'),
            departureDateTo: z
              .string()
              .optional()
              .describe('Latest departure date, YYYY-MM-DD or DD.MM.YYYY'),
            priceMin: z
              .number()
              .optional()
              .describe('Minimum price per person'),
            priceMax: z
              .number()
              .optional()
              .describe('Maximum price per person'),
            mealType: z
              .string()
              .optional()
              .describe('Board type, e.g. all inclusive, śniadania'),
            limit: z.number().optional().describe('Max results, default 50'),
          }),
        },
      ),
    ];
  }

  createPlannerTools(): StructuredToolInterface[] {
    return [
      tool(
        async ({
          originAirport,
          destinationAirport,
          tripStartDate,
          tripEndDate,
          outboundDate,
          returnDate,
          outboundFlexDays,
          returnFlexDays,
          maxBudget,
          budgetCurrency,
          maxStops,
          minLayoverMinutes,
          maxResults,
          destinationRegion,
          excludeDestinationAirports,
          locale,
        }) => {
          const mergedExcludes = [
            ...new Set([
              ...getTripPlannerRequestExcludes(),
              ...(excludeDestinationAirports ?? []).map((code) =>
                code.toUpperCase(),
              ),
            ]),
          ];

          const result = await this.tripPlannerService.searchItineraries({
            originAirport,
            destinationAirport,
            tripStartDate,
            tripEndDate,
            outboundDate,
            returnDate,
            outboundFlexDays,
            returnFlexDays,
            maxBudget,
            budgetCurrency,
            maxStops,
            minLayoverMinutes,
            maxResults,
            destinationRegion,
            excludeDestinationAirports: mergedExcludes,
            locale,
          });

          return JSON.stringify({
            kind: 'trip_planner_result',
            summary: result.summary ?? result.message ?? '',
            result,
            query: {
              originAirport,
              tripStartDate,
              tripEndDate,
              outboundDate,
              returnDate,
              maxBudget,
              budgetCurrency,
              locale,
            },
          });
        },
        {
          name: 'search_trip_itineraries',
          description:
            'Find round-trip itineraries with connections, layover validation, and total price within budget. Returns legs with scheduledTime, arrivalTime, flightNo, and price. Omit destinationAirport to search all reachable destinations ranked by price.',
          schema: z.object({
            originAirport: z
              .string()
              .describe('Home airport IATA code, e.g. KRK or JFK'),
            destinationAirport: z
              .string()
              .optional()
              .describe(
                'Trip destination IATA code, e.g. EDI. Omit to search across reachable destinations.',
              ),
            tripStartDate: z
              .string()
              .optional()
              .describe('Preferred outbound anchor date YYYY-MM-DD'),
            tripEndDate: z
              .string()
              .optional()
              .describe('Preferred return anchor date YYYY-MM-DD'),
            outboundDate: z
              .string()
              .optional()
              .describe('Alias for tripStartDate'),
            returnDate: z.string().optional().describe('Alias for tripEndDate'),
            outboundFlexDays: z
              .number()
              .optional()
              .describe(
                'Outbound flexibility in days around tripStartDate, default 1 (e.g. evening before or next day)',
              ),
            returnFlexDays: z
              .number()
              .optional()
              .describe(
                'Return flexibility in days before tripEndDate, default 1',
              ),
            maxBudget: z.number().describe('Maximum total round-trip budget'),
            budgetCurrency: z
              .string()
              .optional()
              .describe('Budget currency code, default PLN'),
            maxStops: z
              .number()
              .optional()
              .describe('Max stops per direction, default 2'),
            minLayoverMinutes: z
              .number()
              .optional()
              .describe('Minimum layover in minutes, default 40'),
            maxResults: z
              .number()
              .optional()
              .describe('Max itinerary options to return, default 10'),
            destinationRegion: z
              .enum(DESTINATION_REGIONS)
              .optional()
              .describe(
                'When searching without destinationAirport, optionally limit to a region: europe, north_america, central_america, caribbean, south_america, middle_east, africa, asia, oceania. Omit to search all reachable destinations.',
              ),
            excludeDestinationAirports: z
              .array(z.string())
              .optional()
              .describe(
                'IATA codes to skip when suggesting destinations. Usually auto-filled from session for follow-up requests.',
              ),
            locale: z
              .string()
              .optional()
              .describe(
                'BCP 47 locale for labels and descriptions, e.g. en, pl, de',
              ),
          }),
        },
      ),
    ];
  }

  createGeneralTools(): StructuredToolInterface[] {
    const webSearchTool = this.createWebSearchTool();

    return webSearchTool ? [webSearchTool] : [];
  }

  private createWebSearchTool(): StructuredToolInterface | null {
    const apiKey = process.env.TAVILY_API_KEY;

    if (!apiKey) {
      return null;
    }

    return tool(
      async ({ query }) => {
        const response = await fetch('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: apiKey,
            query,
            max_results: 5,
            include_answer: true,
          }),
        });

        if (!response.ok) {
          return JSON.stringify({
            error: `Web search failed with status ${response.status}`,
          });
        }

        const data = (await response.json()) as {
          answer?: string;
          results?: Array<{ title: string; url: string; content: string }>;
        };

        return JSON.stringify({
          answer: data.answer ?? null,
          results: (data.results ?? []).map((result) => ({
            title: result.title,
            url: result.url,
            content: result.content,
          })),
        });
      },
      {
        name: 'web_search',
        description:
          'Search the web for up-to-date travel information, visa rules, airline policies, and other facts not in the database.',
        schema: z.object({
          query: z.string().describe('Search query'),
        }),
      },
    );
  }
}
