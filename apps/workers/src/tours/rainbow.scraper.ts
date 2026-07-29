import { Logger } from '@nestjs/common';
import type { ScrapeResult, ScrapedTour } from './tour-scraper.types';
import {
  absoluteUrl,
  fetchText,
  hashToSourceId,
  parsePolishDate,
  parsePolishPrice,
} from './scraper-utils';

const logger = new Logger('RainbowScraper');

const BASE_URL = 'https://r.pl';
const PAGE_SIZE = 20;
const MAX_PAGES = 5;

export const RAINBOW_DESTINATIONS = [
  'turcja',
  'grecja',
  'egipt',
  'hiszpania',
  'chorwacja',
  'cypr',
  'tunezja',
];

type ParsedCard = {
  href: string;
  title: string;
  pricePerPerson: number | null;
  departureDate: Date | null;
  returnDate: Date | null;
  durationDays: number | null;
  mealType: string | null;
  destinationRegion: string | null;
  departureAirport: string | null;
  hotelRating: number | null;
  sourceKey: string | null;
};

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractField(part: string, field: string): string | null {
  const match = part.match(
    new RegExp(
      `data-test-id="r-typography:szukaj:${field}-\\d+"[^>]*><!--\\[-->([^<]+)`,
    ),
  );

  return match?.[1]?.trim() ?? null;
}

function parseRainbowTermin(value: string | null): {
  departureDate: Date | null;
  returnDate: Date | null;
  durationDays: number | null;
} {
  if (!value) {
    return { departureDate: null, returnDate: null, durationDays: null };
  }

  const dateMatch = value.match(/(\d{2}\.\d{2}\.\d{4})/);
  const daysMatch = value.match(/(\d+)\s*dni/i);
  const nightsMatch = value.match(/(\d+)\s*nocleg/i);
  const departureDate = parsePolishDate(dateMatch?.[1] ?? null);
  const durationDays = daysMatch ? Number.parseInt(daysMatch[1], 10) : null;
  const nights = nightsMatch ? Number.parseInt(nightsMatch[1], 10) : null;

  if (!departureDate) {
    return { departureDate: null, returnDate: null, durationDays };
  }

  const returnDate = new Date(departureDate);
  const offset = nights ?? (durationDays != null ? durationDays - 1 : null);

  if (offset != null && offset > 0) {
    returnDate.setDate(returnDate.getDate() + offset);
  } else {
    return { departureDate, returnDate: null, durationDays };
  }

  return { departureDate, returnDate, durationDays };
}

function parseRainbowLocation(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const regionMatch = value.match(/:\s*(.+)$/);
  return regionMatch?.[1]?.trim() ?? null;
}

function extractCards(html: string): ParsedCard[] {
  const cards: ParsedCard[] = [];
  const parts = html.split('class="n-bloczek szukaj-bloczki__element"');

  for (const part of parts.slice(1)) {
    const hrefMatch = part.match(/href="(\/[^"]*unikalnyKluczOferty=[^"]+)"/);
    const priceMatch = part.match(
      /data-test-id="r-typography:szukaj:cena-aktualna-\d+"[^>]*><!--\[-->([\d\s]+)/,
    );
    const ratingMatch = part.match(/data-rating="(\d+(?:\.\d+)?)"/);
    const keyMatch = part.match(/unikalnyKluczOferty=([^&"]+)/);

    const title = extractField(part, 'tytul');
    const termin = extractField(part, 'termin-wyjazdu');
    const { departureDate, returnDate, durationDays } =
      parseRainbowTermin(termin);

    if (!hrefMatch || !title) {
      continue;
    }

    cards.push({
      href: decodeHtml(hrefMatch[1]),
      title: decodeHtml(title),
      pricePerPerson: parsePolishPrice(priceMatch?.[1] ?? null),
      departureDate,
      returnDate,
      durationDays,
      mealType: extractField(part, 'wyzywienie'),
      destinationRegion: parseRainbowLocation(
        extractField(part, 'lokalizacja'),
      ),
      departureAirport: extractField(part, 'przystanek'),
      hotelRating: ratingMatch ? Number.parseFloat(ratingMatch[1]) : null,
      sourceKey: keyMatch ? decodeHtml(keyMatch[1]) : null,
    });
  }

  return cards;
}

function mapCard(card: ParsedCard, destinationSlug: string): ScrapedTour {
  const sourceId = card.sourceKey ?? hashToSourceId(card.href);

  return {
    sourceId,
    title: card.title,
    offerType: 'wypoczynek',
    destinationCountry: destinationSlug,
    destinationRegion: card.destinationRegion,
    destinationCity: null,
    departureCity: card.departureAirport,
    departureAirport: card.departureAirport,
    departureDate: card.departureDate,
    returnDate: card.returnDate,
    durationDays: card.durationDays,
    price: card.pricePerPerson,
    pricePerPerson: card.pricePerPerson,
    currency: 'PLN',
    mealType: card.mealType,
    hotelRating: card.hotelRating,
    transportType: 'samolot',
    offerUrl: absoluteUrl(BASE_URL, card.href),
    imageUrl: null,
  };
}

export async function scrapeRainbowDestination(
  destinationSlug: string,
): Promise<ScrapeResult> {
  const tours: ScrapedTour[] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const url =
      page === 1
        ? `${BASE_URL}/szukaj?wybraneDokad=${encodeURIComponent(destinationSlug)}`
        : `${BASE_URL}/szukaj?wybraneDokad=${encodeURIComponent(destinationSlug)}&strona=${page}`;

    const html = await fetchText(url);
    const cards = extractCards(html);

    if (cards.length === 0) {
      break;
    }

    for (const card of cards) {
      const tour = mapCard(card, destinationSlug);

      if (seen.has(tour.sourceId)) {
        continue;
      }

      seen.add(tour.sourceId);
      tours.push(tour);
    }

    if (cards.length < PAGE_SIZE) {
      break;
    }
  }

  logger.log(`Scraped ${tours.length} Rainbow offers for ${destinationSlug}`);

  return {
    tours,
    sourceUpdatedAt: new Date(),
  };
}

export async function scrapeRainbow(): Promise<Map<string, ScrapeResult>> {
  const results = new Map<string, ScrapeResult>();

  for (const destination of RAINBOW_DESTINATIONS) {
    results.set(destination, await scrapeRainbowDestination(destination));
  }

  return results;
}
