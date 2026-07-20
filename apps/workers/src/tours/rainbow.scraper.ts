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
  durationDays: number | null;
  mealType: string | null;
  destinationRegion: string | null;
  sourceKey: string | null;
};

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractCards(html: string): ParsedCard[] {
  const cards: ParsedCard[] = [];
  const parts = html.split('class="n-bloczek');

  for (const part of parts.slice(1)) {
    const hrefMatch = part.match(
      /href="(\/[^"]*unikalnyKluczOferty=[^"]+)"/,
    );
    const labelMatch = part.match(/aria-label="([^"]+)"/);
    const priceMatch = part.match(
      /r-bloczek-cena__aktualna[^>]*><!--\[-->([\d\s]+)/,
    );
    const dateMatch = part.match(
      /data-test-id="r-typography:szukaj:data-wylotu[^"]*"[^>]*><!--\[-->([^<]+)/,
    );
    const durationMatch = part.match(
      /data-test-id="r-typography:szukaj:liczba-dni[^"]*"[^>]*><!--\[-->(\d+)/,
    );
    const mealMatch = part.match(
      /data-test-id="r-typography:szukaj:wyzywienie[^"]*"[^>]*><!--\[-->([^<]+)/,
    );
    const regionMatch = part.match(
      /data-test-id="r-typography:szukaj:region[^"]*"[^>]*><!--\[-->([^<]+)/,
    );
    const keyMatch = part.match(/unikalnyKluczOferty=([^&"]+)/);

    if (!hrefMatch || !labelMatch) {
      continue;
    }

    cards.push({
      href: decodeHtml(hrefMatch[1]),
      title: decodeHtml(labelMatch[1]).replace(/\s*-\s*otwórz w nowej karcie$/i, ''),
      pricePerPerson: parsePolishPrice(priceMatch?.[1] ?? null),
      departureDate: parsePolishDate(dateMatch?.[1]?.trim() ?? null),
      durationDays: durationMatch ? Number.parseInt(durationMatch[1], 10) : null,
      mealType: mealMatch?.[1]?.trim() ?? null,
      destinationRegion: regionMatch?.[1]?.trim() ?? null,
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
    departureCity: null,
    departureAirport: null,
    departureDate: card.departureDate,
    returnDate: null,
    durationDays: card.durationDays,
    price: card.pricePerPerson,
    pricePerPerson: card.pricePerPerson,
    currency: 'PLN',
    mealType: card.mealType,
    hotelRating: null,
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
