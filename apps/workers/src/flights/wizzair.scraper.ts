import { Logger } from '@nestjs/common';
import type { ScrapeResult, ScrapedFlight } from './flight-scraper.types';

const logger = new Logger('WizzairScraper');

const LANGUAGE_CODE = 'pl-pl';
const FALLBACK_API_VERSION = '29.6.0';
const MONTHS_AHEAD = 3;
const TIMETABLE_MAX_DAYS = 42;
const ROUTE_CONCURRENCY = 8;
const MAX_SERVER_ERROR_RETRIES = 5;
const RETRY_BASE_MS = 1000;
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
const REQUEST_HEADERS = {
  Accept: 'application/json',
  'Content-Type': 'application/json;charset=UTF-8',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Origin: 'https://www.wizzair.com',
  Referer: 'https://www.wizzair.com/pl-pl/informacje-i-uslugi/rozklad-lotow',
};

type WizzairConnection = {
  iata: string;
  isDirectFlight: boolean;
};

type WizzairCity = {
  iata: string;
  shortName: string;
  countryName: string;
  connections: WizzairConnection[];
};

type WizzairMapResponse = {
  cities: WizzairCity[];
};

export type WizzairAirport = {
  code: string;
  name: string;
  city: { name: string };
};

type TimetablePrice = {
  amount: number;
  currencyCode: string;
};

type TimetableOutbound = {
  departureStation: string;
  arrivalStation: string;
  departureDate: string;
  price: TimetablePrice;
  departureDates: string[];
};

type TimetableResponse = {
  outboundFlights: TimetableOutbound[];
};

type DateWindow = {
  from: string;
  to: string;
};

let cachedApiVersion: string | null = null;
let cachedMap: WizzairMapResponse | null = null;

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

function normalizeCityName(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeFlightNo(destinationIata: string, departure: Date): string {
  return `W6 ${destinationIata} ${formatScheduledTime(departure)}`;
}

function buildTimetableWindows(monthsAhead: number): DateWindow[] {
  const windows: DateWindow[] = [];
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setMonth(end.getMonth() + monthsAhead);

  for (let current = new Date(start); current < end;) {
    const windowEnd = new Date(current);
    windowEnd.setDate(windowEnd.getDate() + TIMETABLE_MAX_DAYS - 1);

    if (windowEnd >= end) {
      windowEnd.setTime(end.getTime());
    }

    windows.push({
      from: formatDateSlug(current),
      to: formatDateSlug(windowEnd),
    });

    current = new Date(windowEnd);
    current.setDate(current.getDate() + 1);
  }

  return windows;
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

function scheduleRateLimitCooldown(status: number | string, url: string): void {
  const newUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;

  if (newUntil <= cooldownUntil) {
    return;
  }

  cooldownUntil = newUntil;
  activeCooldown = null;
  logger.warn(
    `Request blocked (${status}) - scraper paused for 5 minutes, resuming at ${formatResumeTime(new Date(cooldownUntil))}: ${url}`,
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

async function requestWithRetry(
  url: string,
  init: RequestInit,
): Promise<Response> {
  let serverErrorAttempts = 0;

  while (true) {
    await waitForCooldown();

    let response: Response;

    try {
      response = await fetch(url, init);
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
      return response;
    }

    if (response.status === 403 || response.status === 429) {
      scheduleRateLimitCooldown(response.status, url);
      continue;
    }

    if (response.status >= 500 && response.status <= 504) {
      scheduleRateLimitCooldown(response.status, url);
      continue;
    }

    throw new Error(`Wizzair request failed (${response.status}): ${url}`);
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await requestWithRetry(url, { headers: REQUEST_HEADERS });
  return response.json() as Promise<T>;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await requestWithRetry(url, {
    method: 'POST',
    headers: REQUEST_HEADERS,
    body: JSON.stringify(body),
  });
  return response.json() as Promise<T>;
}

async function getApiVersion(): Promise<string> {
  if (cachedApiVersion) {
    return cachedApiVersion;
  }

  try {
    const response = await fetch(`https://www.wizzair.com/${LANGUAGE_CODE}`, {
      headers: { 'User-Agent': REQUEST_HEADERS['User-Agent'] },
    });
    const html = await response.text();
    const match = html.match(/be\.wizzair\.com\/(\d+\.\d+\.\d+)/);
    cachedApiVersion = match?.[1] ?? FALLBACK_API_VERSION;
  } catch {
    cachedApiVersion = FALLBACK_API_VERSION;
  }

  return cachedApiVersion;
}

function apiBase(version: string): string {
  return `https://be.wizzair.com/${version}/Api`;
}

async function getMapData(): Promise<WizzairMapResponse> {
  if (cachedMap) {
    return cachedMap;
  }

  const version = await getApiVersion();
  cachedMap = await fetchJson<WizzairMapResponse>(
    `${apiBase(version)}/asset/map?languageCode=${LANGUAGE_CODE}`,
  );

  return cachedMap;
}

function buildCityLookup(map: WizzairMapResponse): Map<string, WizzairCity> {
  return new Map(map.cities.map((city) => [city.iata, city]));
}

function mapTimetableOutbound(
  entry: TimetableOutbound,
  cityByIata: Map<string, WizzairCity>,
): ScrapedFlight[] {
  const originCity = cityByIata.get(entry.departureStation);
  const destinationCity = cityByIata.get(entry.arrivalStation);

  return entry.departureDates.map((departureIso) => {
    const departure = new Date(departureIso);
    const flightKey = `${entry.departureStation}-${entry.arrivalStation}-${departureIso}`;
    const flightNo = normalizeFlightNo(entry.arrivalStation, departure);

    return {
      sourceId: hashToSourceId(flightKey),
      sourceFlightId: hashToSourceId(flightNo),
      flightNo,
      scheduledDatetime: departure,
      scheduledDate: formatScheduledDate(departure),
      scheduledTime: formatScheduledTime(departure),
      expectedDatetime: null,
      airline: 'Wizz Air',
      airlineIcao: 'WZZ',
      delayed: false,
      delay: null,
      terminal: null,
      checkInNo: null,
      gateId: null,
      destination: destinationCity
        ? normalizeCityName(destinationCity.shortName)
        : entry.arrivalStation,
      destinationIata: entry.arrivalStation,
      origin: originCity
        ? normalizeCityName(originCity.shortName)
        : entry.departureStation,
      originIata: entry.departureStation,
      isCancelled: false,
      statusPl: null,
      statusEn: null,
      price: entry.price.amount,
      currency: entry.price.currencyCode,
    };
  });
}

async function fetchTimetable(
  origin: string,
  destination: string,
  window: DateWindow,
): Promise<ScrapedFlight[]> {
  const version = await getApiVersion();
  const map = await getMapData();
  const cityByIata = buildCityLookup(map);

  const payload = {
    flightList: [
      {
        departureStation: origin,
        arrivalStation: destination,
        from: window.from,
        to: window.to,
      },
      {
        departureStation: destination,
        arrivalStation: origin,
        from: window.from,
        to: window.to,
      },
    ],
    priceType: 'regular',
    adultCount: 1,
    childCount: 0,
    infantCount: 0,
  };

  const result = await postJson<TimetableResponse>(
    `${apiBase(version)}/search/timetable`,
    payload,
  );

  return result.outboundFlights.flatMap((entry) =>
    mapTimetableOutbound(entry, cityByIata),
  );
}

async function scrapeRoute(
  origin: string,
  destination: string,
  windows: DateWindow[],
): Promise<ScrapedFlight[]> {
  const flightsByKey = new Map<string, ScrapedFlight>();

  for (const window of windows) {
    const flights = await fetchTimetable(origin, destination, window);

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

export async function fetchWizzairActiveAirports(): Promise<WizzairAirport[]> {
  const map = await getMapData();

  return map.cities.map((city) => ({
    code: city.iata,
    name: normalizeCityName(city.shortName),
    city: { name: normalizeCityName(city.shortName) },
  }));
}

async function fetchDestinations(origin: string): Promise<string[]> {
  const map = await getMapData();
  const city = map.cities.find((entry) => entry.iata === origin);

  if (!city) {
    return [];
  }

  return city.connections
    .filter((connection) => connection.isDirectFlight)
    .map((connection) => connection.iata);
}

export async function scrapeWizzairDeparturesForAirport(
  origin: string,
): Promise<ScrapeResult> {
  const destinations = await fetchDestinations(origin);
  const windows = buildTimetableWindows(MONTHS_AHEAD);
  const flightsByKey = new Map<string, ScrapedFlight>();

  const routeFlights = await runWithConcurrency(
    destinations,
    ROUTE_CONCURRENCY,
    async (destination) => scrapeRoute(origin, destination, windows),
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

export async function scrapeWizzairDepartures(): Promise<
  Map<string, ScrapeResult>
> {
  const airports = await fetchWizzairActiveAirports();
  const results = new Map<string, ScrapeResult>();

  for (const airport of airports) {
    results.set(
      airport.code,
      await scrapeWizzairDeparturesForAirport(airport.code),
    );
  }

  return results;
}
