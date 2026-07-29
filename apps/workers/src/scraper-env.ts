function parseBooleanEnv(
  value: string | undefined,
  defaultValue: boolean,
): boolean {
  if (value == null || value.trim() === '') {
    return defaultValue;
  }

  switch (value.trim().toLowerCase()) {
    case '1':
    case 'true':
    case 'yes':
    case 'on':
      return true;
    case '0':
    case 'false':
    case 'no':
    case 'off':
      return false;
    default:
      return defaultValue;
  }
}

export const flightsScraperEnabled = parseBooleanEnv(
  process.env.SCRAPER_FLIGHTS_ENABLED,
  true,
);

export const toursScraperEnabled = parseBooleanEnv(
  process.env.SCRAPER_TOURS_ENABLED,
  true,
);
