import { Logger } from '@nestjs/common';
import type { ScrapeResult, ScrapedTour } from './tour-scraper.types';
import { absoluteUrl, fetchText } from './scraper-utils';

const logger = new Logger('DustrideScraper');

const BASE_URL = 'https://dustride.pl';

const DUSTRIDE_LISTINGS = [
  {
    scope: 'wycieczki-adv',
    path: '/kategoria-produktu/wycieczki-adv/',
    offerType: 'wycieczka adventure',
  },
  {
    scope: 'wycieczki-asfaltowe',
    path: '/kategoria-produktu/wycieczki-asfaltowe/',
    offerType: 'wycieczka motocyklowa',
  },
];

type DustrideCard = {
  sourceId: string;
  title: string;
  offerUrl: string;
  imageUrl: string | null;
  price: number | null;
  currency: string | null;
  offerType: string;
};

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#8211;/g, '-')
    .replace(/&#8222;/g, '"')
    .replace(/&#rdquo;/g, '"')
    .replace(/&#122;&#322;/g, 'zł');
}

function stripHtml(value: string): string {
  return decodeHtml(
    value
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function parseDustridePrice(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }

  const cleaned = stripHtml(value)
    .replace(/[^\d,.\s]/g, '')
    .replace(/\s/g, '');

  if (!cleaned) {
    return null;
  }

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  let normalized: string;

  if (lastComma !== -1 && lastDot !== -1) {
    normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else if (lastComma !== -1) {
    const [, decimals] = cleaned.split(',');
    normalized =
      decimals?.length === 2
        ? cleaned.replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else if (lastDot !== -1) {
    const parts = cleaned.split('.');
    const decimals = parts.at(-1) ?? '';
    normalized =
      decimals.length === 2 && parts.length === 2
        ? cleaned
        : cleaned.replace(/\./g, '');
  } else {
    normalized = cleaned;
  }

  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseCurrency(fragment: string): string | null {
  if (fragment.includes('&euro;') || fragment.includes('€')) {
    return 'EUR';
  }

  if (
    fragment.includes('woocommerce-Price-currencySymbol">&#122;&#322;') ||
    fragment.includes('zł')
  ) {
    return 'PLN';
  }

  return null;
}

function parseDustrideCards(html: string, offerType: string): DustrideCard[] {
  const cards: DustrideCard[] = [];
  const matches = html.matchAll(/<li class="product\b[\s\S]*?<\/li>/g);

  for (const match of matches) {
    const cardHtml = match[0];
    const productDataMatch = cardHtml.match(
      /data-gtm4wp_product_data="([^"]+)"/,
    );
    const hrefMatch = cardHtml.match(
      /<a href="(https:\/\/dustride\.pl\/produkt\/[^"]+)"/,
    );
    const imageMatch = cardHtml.match(/data-src="([^"]+)"/);

    if (!productDataMatch || !hrefMatch) {
      continue;
    }

    const productData = JSON.parse(decodeHtml(productDataMatch[1])) as {
      sku?: string;
      item_id?: string | number;
      item_name?: string;
      price?: number;
    };

    const priceMatch = cardHtml.match(/<span class="price">([\s\S]*?)<\/span>/);
    const gtmPrice =
      productData.price && productData.price > 0 ? productData.price : null;
    const htmlPrice = parseDustridePrice(priceMatch?.[1] ?? null);

    cards.push({
      sourceId: String(productData.sku ?? productData.item_id ?? hrefMatch[1]),
      title: stripHtml(productData.item_name ?? 'Oferta Dustride'),
      offerUrl: hrefMatch[1],
      imageUrl: imageMatch
        ? absoluteUrl(BASE_URL, decodeHtml(imageMatch[1]))
        : null,
      price: gtmPrice ?? htmlPrice,
      currency: parseCurrency(priceMatch?.[1] ?? ''),
      offerType,
    });
  }

  return cards;
}

function parseDustrideDuration(html: string): number | null {
  const patterns = [
    /(\d+)-dniow(?:a|y)/i,
    /(\d+)\s*dniowa/i,
    /(\d+)\s*dniowy/i,
    /(\d+)\s*dni\b/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);

    if (match) {
      return Number.parseInt(match[1], 10);
    }
  }

  return null;
}

function extractLocation(title: string): string | null {
  const location = title
    .replace(/^(ADV|GT)\s+/i, '')
    .replace(/^Wycieczka\s+/i, '')
    .trim();

  return location.length > 0 ? location : null;
}

async function enrichDustrideCard(card: DustrideCard): Promise<ScrapedTour> {
  const html = await fetchText(card.offerUrl);
  const durationDays = parseDustrideDuration(html);
  const imageMatch = html.match(/<meta property="og:image" content="([^"]+)"/);

  const location = extractLocation(card.title);

  return {
    sourceId: card.sourceId,
    title: card.title,
    offerType: card.offerType,
    destinationCountry: null,
    destinationRegion: location,
    destinationCity: null,
    departureCity: null,
    departureAirport: null,
    departureDate: null,
    returnDate: null,
    durationDays,
    price: card.price,
    pricePerPerson: card.price,
    currency: card.currency,
    mealType: null,
    hotelRating: null,
    transportType: 'motocykl',
    offerUrl: card.offerUrl,
    imageUrl: imageMatch?.[1] ?? card.imageUrl,
  };
}

export async function scrapeDustrideListing(listing: {
  scope: string;
  path: string;
  offerType: string;
}): Promise<ScrapeResult> {
  const html = await fetchText(`${BASE_URL}${listing.path}`);
  const cards = parseDustrideCards(html, listing.offerType);
  const tours: ScrapedTour[] = [];
  const seen = new Set<string>();

  for (const card of cards) {
    if (seen.has(card.sourceId)) {
      continue;
    }

    seen.add(card.sourceId);
    tours.push(await enrichDustrideCard(card));
  }

  logger.log(`Scraped ${tours.length} Dustride offers for ${listing.scope}`);

  return {
    tours,
    sourceUpdatedAt: new Date(),
  };
}

export async function scrapeDustride(): Promise<Map<string, ScrapeResult>> {
  const results = new Map<string, ScrapeResult>();

  for (const listing of DUSTRIDE_LISTINGS) {
    results.set(listing.scope, await scrapeDustrideListing(listing));
  }

  return results;
}
