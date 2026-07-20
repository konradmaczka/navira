import { AsyncLocalStorage } from 'node:async_hooks';

type TripPlannerRequestContext = {
  excludeDestinationAirports: string[];
};

const tripPlannerRequestStorage =
  new AsyncLocalStorage<TripPlannerRequestContext>();

export function runWithTripPlannerExcludes<T>(
  excludeDestinationAirports: string[],
  fn: () => Promise<T>,
): Promise<T> {
  return tripPlannerRequestStorage.run({ excludeDestinationAirports }, fn);
}

export function getTripPlannerRequestExcludes(): string[] {
  return tripPlannerRequestStorage.getStore()?.excludeDestinationAirports ?? [];
}
