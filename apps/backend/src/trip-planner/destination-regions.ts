import {
  AFRICA_COUNTRY_CODES,
  ASIA_COUNTRY_CODES,
  CARIBBEAN_COUNTRY_CODES,
  CENTRAL_AMERICA_COUNTRY_CODES,
  EUROPE_COUNTRY_CODES,
  MIDDLE_EAST_COUNTRY_CODES,
  NORTH_AMERICA_COUNTRY_CODES,
  OCEANIA_COUNTRY_CODES,
  SOUTH_AMERICA_COUNTRY_CODES,
} from './region-country-codes';

export const DESTINATION_REGIONS = [
  'europe',
  'north_america',
  'central_america',
  'caribbean',
  'south_america',
  'middle_east',
  'africa',
  'asia',
  'oceania',
] as const;

export type DestinationRegion = (typeof DESTINATION_REGIONS)[number];

export const DESTINATION_REGION_COUNTRY_CODES: Record<
  DestinationRegion,
  readonly string[]
> = {
  europe: EUROPE_COUNTRY_CODES,
  north_america: NORTH_AMERICA_COUNTRY_CODES,
  central_america: CENTRAL_AMERICA_COUNTRY_CODES,
  caribbean: CARIBBEAN_COUNTRY_CODES,
  south_america: SOUTH_AMERICA_COUNTRY_CODES,
  middle_east: MIDDLE_EAST_COUNTRY_CODES,
  africa: AFRICA_COUNTRY_CODES,
  asia: ASIA_COUNTRY_CODES,
  oceania: OCEANIA_COUNTRY_CODES,
};
