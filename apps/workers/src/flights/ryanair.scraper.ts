import { Logger } from '@nestjs/common';
import type { ScrapeResult, ScrapedFlight } from './flight-scraper.types';

const logger = new Logger('RyanairScraper');

const MARKET = 'pl-pl';
const MONTHS_AHEAD = 3;
const WINDOW_DAYS = 7;
const ROUTE_CONCURRENCY = 8;
const MAX_SERVER_ERROR_RETRIES = 5;
const RETRY_BASE_MS = 1000;
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
const REQUEST_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
};

type RyanairAirport = {
  code: string;
  name: string;
  city: { name: string };
};

type RyanairRoute = {
  arrivalAirport: RyanairAirport;
};

type FareAirport = {
  iataCode: string;
  name: string;
  city: { name: string };
};

type FareLeg = {
  departureAirport: FareAirport;
  arrivalAirport: FareAirport;
  departureDate: string;
  arrivalDate: string;
  price: {
    value: number;
    currencyCode: string;
  };
  flightKey: string;
  flightNumber: string;
};

type OneWayFaresResponse = {
  fares: Array<{
    outbound: FareLeg;
  }>;
};

type DateWindow = {
  from: string;
  to: string;
};

function hashToSourceId(value: string): number {
  let hash = 0;

  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }

  return Math.abs(hash) || 1;
}

function formatDateSlug(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatScheduledDate(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatScheduledTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function normalizeFlightNo(value: string): string {
  const compact = value.replace(/\s+/g, '');
  const match = compact.match(/^(FR)(\d+)$/i);

  if (match) {
    return `${match[1].toUpperCase()} ${match[2]}`;
  }

  return value.trim();
}

function buildWeeklyWindows(monthsAhead: number): DateWindow[] {
  const windows: DateWindow[] = [];
  const start = new Date();
  start.setHours(12, 0, 0, 0);

  const end = new Date(start);
  end.setMonth(end.getMonth() + monthsAhead);

  for (
    let current = new Date(start);
    current <= end;
    current.setDate(current.getDate() + WINDOW_DAYS)
  ) {
    const windowEnd = new Date(current);
    windowEnd.setDate(windowEnd.getDate() + WINDOW_DAYS - 1);

    if (windowEnd > end) {
      windowEnd.setTime(end.getTime());
    }

    windows.push({
      from: formatDateSlug(current),
      to: formatDateSlug(windowEnd),
    });
  }

  return windows;
}

function mapOutboundLeg(leg: FareLeg): ScrapedFlight {
  const departure = new Date(leg.departureDate);
  const arrival = new Date(leg.arrivalDate);

  return {
    sourceId: hashToSourceId(leg.flightKey),
    sourceFlightId: hashToSourceId(leg.flightNumber),
    flightNo: normalizeFlightNo(leg.flightNumber),
    scheduledDatetime: departure,
    scheduledDate: formatScheduledDate(departure),
    scheduledTime: formatScheduledTime(departure),
    expectedDatetime: arrival,
    airline: 'Ryanair',
    airlineIcao: 'RYR',
    delayed: false,
    delay: null,
    terminal: null,
    checkInNo: null,
    gateId: null,
    destination: leg.arrivalAirport.city.name,
    destinationIata: leg.arrivalAirport.iataCode,
    origin: leg.departureAirport.city.name,
    originIata: leg.departureAirport.iataCode,
    isCancelled: false,
    statusPl: null,
    statusEn: null,
    price: leg.price.value,
    currency: leg.price.currencyCode,
  };
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function formatResumeTime(date: Date): string {
  return date.toLocaleString('pl-PL', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

let cooldownUntil = 0;
let activeCooldown: Promise<void> | null = null;

function scheduleRateLimitCooldown(status: number, url: string): void {
  const newUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;

  if (newUntil <= cooldownUntil) {
    return;
  }

  cooldownUntil = newUntil;
  activeCooldown = null;
  logger.warn(
    `Rate limit (${status}) - scraper paused for 5 minutes, resuming at ${formatResumeTime(new Date(cooldownUntil))}: ${url}`,
  );
}

async function waitForCooldown(): Promise<void> {
  while (Date.now() < cooldownUntil) {
    if (!activeCooldown) {
      activeCooldown = sleep(cooldownUntil - Date.now()).finally(() => {
        activeCooldown = null;
        logger.log(`Scraper resumed at ${formatResumeTime(new Date())}`);
      });
    }

    await activeCooldown;
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  let serverErrorAttempts = 0;

  while (true) {
    await waitForCooldown();

    let response: Response;

    try {
      response = await fetch(url, { headers: REQUEST_HEADERS });
    } catch (error) {
      if (serverErrorAttempts >= MAX_SERVER_ERROR_RETRIES) {
        throw error;
      }

      const delayMs = RETRY_BASE_MS * 2 ** serverErrorAttempts;
      logger.warn(
        `Network error, retry ${serverErrorAttempts + 1}/${MAX_SERVER_ERROR_RETRIES} in ${delayMs}ms: ${url}`,
      );
      await sleep(delayMs);
      serverErrorAttempts += 1;
      continue;
    }

    if (response.ok) {
      return response.json() as Promise<T>;
    }

    if (response.status === 403 || response.status === 429) {
      scheduleRateLimitCooldown(response.status, url);
      continue;
    }

    if (response.status >= 500 && response.status <= 504) {
      if (serverErrorAttempts >= MAX_SERVER_ERROR_RETRIES) {
        throw new Error(`Ryanair request failed (${response.status}): ${url}`);
      }

      const delayMs = RETRY_BASE_MS * 2 ** serverErrorAttempts;
      logger.warn(
        `Request failed (${response.status}), retry ${serverErrorAttempts + 1}/${MAX_SERVER_ERROR_RETRIES} in ${delayMs}ms: ${url}`,
      );
      await sleep(delayMs);
      serverErrorAttempts += 1;
      continue;
    }

    throw new Error(`Ryanair request failed (${response.status}): ${url}`);
  }
}

export async function fetchRyanairActiveAirports(): Promise<RyanairAirport[]> {
  return fetchJson<RyanairAirport[]>(
    `https://www.ryanair.com/api/views/locate/5/airports/${MARKET.split('-')[0]}/active`,
  );
}

async function fetchRoutes(origin: string): Promise<RyanairRoute[]> {
  return fetchJson<RyanairRoute[]>(
    `https://www.ryanair.com/api/views/locate/searchWidget/routes/pl/airport/${origin}`,
  );
}

async function fetchOneWayFares(
  origin: string,
  destination: string,
  window: DateWindow,
): Promise<ScrapedFlight[]> {
  const params = new URLSearchParams({
    departureAirportIataCode: origin,
    arrivalAirportIataCode: destination,
    outboundDepartureDateFrom: window.from,
    outboundDepartureDateTo: window.to,
    market: MARKET,
    adultPaxCount: '1',
    pageNumber: '0',
  });

  const result = await fetchJson<OneWayFaresResponse>(
    `https://www.ryanair.com/api/farfnd/v4/oneWayFares?${params}`,
  );

  return result.fares.map((fare) => mapOutboundLeg(fare.outbound));
}

async function scrapeRoute(
  origin: string,
  destination: string,
  windows: DateWindow[],
): Promise<ScrapedFlight[]> {
  const flightsByKey = new Map<string, ScrapedFlight>();

  for (const window of windows) {
    const flights = await fetchOneWayFares(origin, destination, window);

    for (const flight of flights) {
      const key = `${flight.flightNo}:${flight.scheduledDatetime.toISOString()}`;
      flightsByKey.set(key, flight);
    }
  }

  return [...flightsByKey.values()];
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;

  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (index < items.length) {
        const current = items[index];
        index += 1;
        results.push(await worker(current));
      }
    },
  );

  await Promise.all(runners);
  return results;
}

export async function scrapeRyanairDeparturesForAirport(
  origin: string,
): Promise<ScrapeResult> {
  const routes = await fetchRoutes(origin);
  const windows = buildWeeklyWindows(MONTHS_AHEAD);
  const flightsByKey = new Map<string, ScrapedFlight>();

  const routeFlights = await runWithConcurrency(
    routes,
    ROUTE_CONCURRENCY,
    async (route) => scrapeRoute(origin, route.arrivalAirport.code, windows),
  );

  for (const flights of routeFlights) {
    for (const flight of flights) {
      const key = `${flight.flightNo}:${flight.scheduledDatetime.toISOString()}:${flight.destinationIata}`;
      flightsByKey.set(key, flight);
    }
  }

  return {
    flights: [...flightsByKey.values()],
    sourceUpdatedAt: new Date(),
  };
}

export async function scrapeRyanairDepartures(): Promise<
  Map<string, ScrapeResult>
> {
  const airports = await fetchRyanairActiveAirports();
  const results = new Map<string, ScrapeResult>();

  for (const airport of airports) {
    results.set(
      airport.code,
      await scrapeRyanairDeparturesForAirport(airport.code),
    );
  }

  return results;
}
