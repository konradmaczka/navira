import { Logger } from '@nestjs/common';
import type { ScrapeResult, ScrapedTour } from './tour-scraper.types';
import {
  absoluteUrl,
  decodeNextData,
  fetchText,
  parsePolishDate,
  parsePolishPrice,
} from './scraper-utils';

const logger = new Logger('TuiScraper');

const BASE_URL = 'https://www.tui.pl';
const MAX_PAGES = 5;

export const TUI_LISTINGS = [
  {
    scope: 'turcja-last-minute',
    path: '/wypoczynek/turcja/oferty-last-minute',
  },
  {
    scope: 'turcja-samolotem',
    path: '/wypoczynek/turcja/oferty-wakacje-samolotem',
  },
  {
    scope: 'grecja-last-minute',
    path: '/wypoczynek/grecja/oferty-last-minute',
  },
  { scope: 'egipt-last-minute', path: '/wypoczynek/egipt/oferty-last-minute' },
  {
    scope: 'hiszpania-last-minute',
    path: '/wypoczynek/hiszpania/oferty-last-minute',
  },
  { scope: 'last-minute', path: '/last-minute' },
];

type TuiOffer = {
  offerCode?: string;
  hotelName?: string;
  hotelStandard?: number;
  city?: string;
  duration?: number;
  offerUrl?: string;
  url?: string;
  breadcrumbs?: Array<{ label?: string }> | string;
  discountFullPrice?: string | number;
  discountPerPersonPrice?: string | number;
  originalPerPersonPrice?: string | number;
  price?: number;
  departureDate?: string;
  returnDate?: string;
  departureAirport?: string;
  boardType?: string;
  currency?: string;
  imageUrl?: string;
  image?: { url?: string };
  tripAdvisorRating?: number;
};

type TuiOffersBlock = {
  pagination?: { pagesCount?: number; page?: number };
  offers?: TuiOffer[];
};

function getOffersBlocks(payload: Record<string, unknown>): TuiOffersBlock[] {
  const pageProps = payload.props as
    { pageProps?: Record<string, unknown> } | undefined;
  const initialOffersData = pageProps?.pageProps?.initialOffersData;

  if (Array.isArray(initialOffersData)) {
    return initialOffersData as TuiOffersBlock[];
  }

  const topOffers = pageProps?.pageProps?.initialTopOffersData;

  if (Array.isArray(topOffers) && topOffers.length > 0) {
    return [{ offers: topOffers as TuiOffer[] }];
  }

  return [];
}

function mapOffer(offer: TuiOffer): ScrapedTour {
  const breadcrumbs = Array.isArray(offer.breadcrumbs)
    ? offer.breadcrumbs.map((item) => item.label).filter(Boolean)
    : (offer.breadcrumbs?.split('/').map((item) => item.trim()) ?? []);

  const pricePerPerson =
    parsePolishPrice(offer.discountPerPersonPrice) ??
    parsePolishPrice(offer.originalPerPersonPrice) ??
    (typeof offer.price === 'number' ? offer.price : null);
  const price = parsePolishPrice(offer.discountFullPrice) ?? pricePerPerson;
  const offerPath = offer.offerUrl ?? offer.url ?? '/';

  return {
    sourceId: offer.offerCode ?? offerPath,
    title: offer.hotelName ?? 'Oferta TUI',
    offerType: 'wypoczynek',
    destinationCountry: breadcrumbs[0] ?? null,
    destinationRegion: breadcrumbs[1] ?? null,
    destinationCity: offer.city ?? breadcrumbs[2] ?? null,
    departureCity: null,
    departureAirport: offer.departureAirport ?? null,
    departureDate: parsePolishDate(offer.departureDate ?? null),
    returnDate: parsePolishDate(offer.returnDate ?? null),
    durationDays: offer.duration ?? null,
    price,
    pricePerPerson,
    currency: offer.currency ?? 'PLN',
    mealType: offer.boardType ?? null,
    hotelRating: offer.hotelStandard ?? offer.tripAdvisorRating ?? null,
    transportType: 'samolot',
    offerUrl: absoluteUrl(BASE_URL, offerPath),
    imageUrl: offer.imageUrl ?? offer.image?.url ?? null,
  };
}

export async function scrapeTuiListing(listing: {
  scope: string;
  path: string;
}): Promise<ScrapeResult> {
  const tours: ScrapedTour[] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url =
      page === 1
        ? `${BASE_URL}${listing.path}`
        : `${BASE_URL}${listing.path}?page=${page}`;

    const html = await fetchText(url);
    const payload = decodeNextData(html) as Record<string, unknown>;
    const blocks = getOffersBlocks(payload);

    if (blocks.length === 0) {
      break;
    }

    let pageOffers = 0;

    for (const block of blocks) {
      for (const offer of block.offers ?? []) {
        const tour = mapOffer(offer);

        if (seen.has(tour.sourceId)) {
          continue;
        }

        seen.add(tour.sourceId);
        tours.push(tour);
        pageOffers += 1;
      }
    }

    if (pageOffers === 0) {
      break;
    }

    const pagesCount = blocks[0]?.pagination?.pagesCount;

    if (pagesCount != null && page >= pagesCount) {
      break;
    }
  }

  logger.log(`Scraped ${tours.length} TUI offers for ${listing.scope}`);

  return {
    tours,
    sourceUpdatedAt: new Date(),
  };
}

export async function scrapeTui(): Promise<Map<string, ScrapeResult>> {
  const results = new Map<string, ScrapeResult>();

  for (const listing of TUI_LISTINGS) {
    results.set(listing.scope, await scrapeTuiListing(listing));
  }

  return results;
}
