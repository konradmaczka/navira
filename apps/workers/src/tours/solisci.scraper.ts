import { Logger } from '@nestjs/common';
import type { ScrapeResult, ScrapedTour } from './tour-scraper.types';
import { absoluteUrl, fetchText } from './scraper-utils';

const logger = new Logger('SolisciScraper');

const BASE_URL = 'https://solisci.pl';

type SolisciOffer = {
  uuid?: string;
  slug?: string;
  name?: string;
  additionalName?: string;
  duration?: number;
  labelType?: string | null;
  price?: { value?: number | null; currencyCode?: string | null } | null;
  hotDeal?: {
    price?: { value?: number | null; currencyCode?: string | null } | null;
  } | null;
  firstMinuteDeal?: {
    price?: { value?: number | null; currencyCode?: string | null } | null;
  } | null;
  backgroundImage?: { url?: string | null } | null;
};

function extractNuxtPayload(html: string): unknown[] {
  const match = html.match(
    /<script type="application\/json" data-nuxt-data="nuxt-app" data-ssr="true" id="__NUXT_DATA__">([\s\S]*?)<\/script>/,
  );

  if (!match) {
    throw new Error('Missing __NUXT_DATA__ payload');
  }

  return JSON.parse(match[1]) as unknown[];
}

function resolveNuxtValue(
  raw: unknown[],
  value: unknown,
  cache = new Map<number, unknown>(),
  resolving = new Set<number>(),
): unknown {
  if (
    value == null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value >= raw.length) {
      return value;
    }

    if (cache.has(value)) {
      return cache.get(value);
    }

    if (resolving.has(value)) {
      return null;
    }

    resolving.add(value);
    const target = raw[value];
    let resolved: unknown;

    if (Array.isArray(target)) {
      if (target[0] === 'ShallowReactive') {
        resolved = resolveNuxtValue(raw, target[1], cache, resolving);
      } else {
        const items: unknown[] = [];
        cache.set(value, items);

        for (const item of target) {
          items.push(resolveNuxtValue(raw, item, cache, resolving));
        }

        resolved = items;
      }
    } else if (target && typeof target === 'object') {
      const object: Record<string, unknown> = {};
      cache.set(value, object);

      for (const [key, nestedValue] of Object.entries(target)) {
        object[key] = resolveNuxtValue(raw, nestedValue, cache, resolving);
      }

      resolved = object;
    } else {
      resolved = target;
    }

    cache.set(value, resolved);
    resolving.delete(value);
    return resolved;
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveNuxtValue(raw, item, cache, resolving));
  }

  if (typeof value === 'object') {
    const object: Record<string, unknown> = {};

    for (const [key, nestedValue] of Object.entries(value)) {
      object[key] = resolveNuxtValue(raw, nestedValue, cache, resolving);
    }

    return object;
  }

  return value;
}

function getOfferPages(
  payload: unknown[],
): Array<{ content?: SolisciOffer[] }> {
  const root = resolveNuxtValue(payload, 1) as {
    data?: { loadOffers?: Array<{ content?: SolisciOffer[] }> };
  };

  return root.data?.loadOffers ?? [];
}

function getBestPrice(offer: SolisciOffer): {
  value: number | null;
  currency: string | null;
} {
  const discounted =
    offer.hotDeal?.price ?? offer.firstMinuteDeal?.price ?? offer.price ?? null;

  return {
    value: discounted?.value ?? offer.price?.value ?? null,
    currency: discounted?.currencyCode ?? offer.price?.currencyCode ?? null,
  };
}

function mapOffer(offer: SolisciOffer): ScrapedTour {
  const location = offer.additionalName?.trim() ?? null;
  const primaryLocation = location?.split(',')[0]?.trim() ?? null;
  const bestPrice = getBestPrice(offer);

  return {
    sourceId: offer.uuid ?? offer.slug ?? offer.name ?? 'solisci-offer',
    title: offer.name ?? 'Oferta Solisci',
    offerType: offer.labelType?.toLowerCase().replace(/_/g, '-') ?? 'wyprawa',
    destinationCountry: primaryLocation,
    destinationRegion: location,
    destinationCity: null,
    departureCity: null,
    departureAirport: null,
    departureDate: null,
    returnDate: null,
    durationDays: offer.duration ?? null,
    price: bestPrice.value,
    pricePerPerson: bestPrice.value,
    currency: bestPrice.currency,
    mealType: null,
    hotelRating: null,
    transportType: 'wyprawa',
    offerUrl: absoluteUrl(BASE_URL, `/wyprawy/${offer.slug ?? ''}`),
    imageUrl: offer.backgroundImage?.url ?? null,
  };
}

export async function scrapeSolisciPage(page: number): Promise<ScrapeResult> {
  const url =
    page === 1 ? `${BASE_URL}/wyprawy` : `${BASE_URL}/wyprawy?page=${page}`;
  const html = await fetchText(url);
  const payload = extractNuxtPayload(html);
  const offerPages = getOfferPages(payload);
  const offers = offerPages.flatMap((entry) => entry.content ?? []);
  const tours = offers
    .filter((offer) => offer.uuid || offer.slug || offer.name)
    .map(mapOffer);

  logger.log(`Scraped ${tours.length} Solisci offers for page ${page}`);

  return {
    tours,
    sourceUpdatedAt: new Date(),
  };
}

export async function scrapeSolisci(): Promise<Map<string, ScrapeResult>> {
  const results = new Map<string, ScrapeResult>();

  for (let page = 1; page <= 3; page += 1) {
    results.set(`page-${page}`, await scrapeSolisciPage(page));
  }

  return results;
}
