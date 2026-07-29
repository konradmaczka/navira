import { Logger } from '@nestjs/common';
import type { ScrapeResult, ScrapedTour } from './tour-scraper.types';
import {
  absoluteUrl,
  decodeNextData,
  fetchText,
  hashToSourceId,
  parsePolishDate,
} from './scraper-utils';

const logger = new Logger('ItakaScraper');

const BASE_URL = 'https://www.itaka.pl';
const PAGE_SIZE = 15;
const MAX_PAGES = 5;

export const ITAKA_DESTINATIONS = [
  'Turcja',
  'Grecja',
  'Egipt',
  'Hiszpania',
  'Chorwacja',
  'Cypr',
  'Tunezja',
];

type ItakaRate = {
  id?: string;
  supplierObjectId?: string;
  rateType?: string;
  currency?: string;
  price?: number;
  participantGroups?: Array<{ price?: number }>;
  duration?: { days?: number };
  segments?: Array<Record<string, unknown>>;
};

function getRatesList(data: Record<string, unknown>): ItakaRate[] {
  const main = data.main as Record<string, unknown> | undefined;

  if (!main) {
    return [];
  }

  const rates = main.rates as { list?: ItakaRate[] } | undefined;
  const multiRoomRates = main.multiRoomRates as
    { list?: ItakaRate[] } | undefined;

  return rates?.list ?? multiRoomRates?.list ?? [];
}

function getSegment<T extends Record<string, unknown>>(
  rate: ItakaRate,
  type: string,
): T | null {
  const segment = rate.segments?.find((item) => item.type === type);
  return (segment as T | undefined) ?? null;
}

function mapRate(rate: ItakaRate, destination: string): ScrapedTour {
  const flightOut = getSegment<{
    beginDate?: string;
    beginDateTime?: string;
    departure?: { title?: string };
    destination?: { title?: string };
  }>(rate, 'flight');
  const flightBack = rate.segments
    ?.filter((segment) => segment.type === 'flight')
    .at(-1) as { beginDate?: string; endDate?: string } | undefined;
  const hotel = getSegment<{
    beginDate?: string;
    endDate?: string;
    meal?: { title?: string };
    content?: {
      title?: string;
      hotelRating?: number;
      photos?: { gallery?: string[] };
      geographicalIdentifiers?: Array<{
        id?: string;
        title?: string;
        type?: string;
      }>;
    };
  }>(rate, 'hotel');

  const priceTotal = rate.price ?? rate.participantGroups?.[0]?.price ?? null;
  const price = priceTotal != null ? priceTotal / 100 : null;
  const participants = (
    rate.participantGroups?.[0] as { participants?: Array<{ price?: number }> }
  )?.participants;
  const pricePerPerson =
    participants?.[0]?.price != null ? participants[0].price / 100 : price;

  const country =
    hotel?.content?.geographicalIdentifiers?.find(
      (item) => item.type === 'country',
    )?.title ?? destination;
  const region =
    hotel?.content?.geographicalIdentifiers?.find(
      (item) => item.type === 'province',
    )?.title ?? null;

  const sourceId =
    rate.id ??
    `${rate.supplierObjectId ?? 'unknown'}:${flightOut?.beginDate ?? flightOut?.beginDateTime ?? ''}`;

  return {
    sourceId: hashToSourceId(sourceId),
    title: hotel?.content?.title ?? rate.supplierObjectId ?? 'Oferta Itaka',
    offerType: rate.rateType ?? 'holidays',
    destinationCountry: country,
    destinationRegion: region,
    destinationCity: flightOut?.destination?.title ?? null,
    departureCity: flightOut?.departure?.title ?? null,
    departureAirport: flightOut?.departure?.title ?? null,
    departureDate: parsePolishDate(
      flightOut?.beginDate ?? flightOut?.beginDateTime?.slice(0, 10) ?? null,
    ),
    returnDate: parsePolishDate(flightBack?.endDate ?? hotel?.endDate ?? null),
    durationDays: rate.duration?.days ?? null,
    price,
    pricePerPerson,
    currency: rate.currency ?? 'PLN',
    mealType: hotel?.meal?.title ?? null,
    hotelRating:
      hotel?.content?.hotelRating != null
        ? hotel.content.hotelRating / 10
        : null,
    transportType: 'samolot',
    offerUrl: absoluteUrl(
      BASE_URL,
      `/oferta/${rate.supplierObjectId?.toLowerCase() ?? hashToSourceId(sourceId)}`,
    ),
    imageUrl: hotel?.content?.photos?.gallery?.[0] ?? null,
  };
}

export async function scrapeItakaDestination(
  destination: string,
): Promise<ScrapeResult> {
  const tours: ScrapedTour[] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url =
      page === 1
        ? `${BASE_URL}/wyniki-wyszukiwania/?destinations=${encodeURIComponent(destination)}`
        : `${BASE_URL}/wyniki-wyszukiwania/?destinations=${encodeURIComponent(destination)}&page=${page}`;

    const html = await fetchText(url);
    const payload = decodeNextData(html) as {
      props?: {
        pageProps?: {
          initialQueryState?: {
            queries?: Array<{ state?: { data?: Record<string, unknown> } }>;
          };
        };
      };
    };
    const data =
      payload.props?.pageProps?.initialQueryState?.queries?.[0]?.state?.data;

    if (!data) {
      break;
    }

    const rates = getRatesList(data);

    if (rates.length === 0) {
      break;
    }

    for (const rate of rates) {
      const tour = mapRate(rate, destination);

      if (seen.has(tour.sourceId)) {
        continue;
      }

      seen.add(tour.sourceId);
      tours.push(tour);
    }

    if (rates.length < PAGE_SIZE) {
      break;
    }
  }

  logger.log(`Scraped ${tours.length} Itaka offers for ${destination}`);

  return {
    tours,
    sourceUpdatedAt: new Date(),
  };
}

export async function scrapeItaka(): Promise<Map<string, ScrapeResult>> {
  const results = new Map<string, ScrapeResult>();

  for (const destination of ITAKA_DESTINATIONS) {
    results.set(destination, await scrapeItakaDestination(destination));
  }

  return results;
}
