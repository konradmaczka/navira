import type { DestinationRegion } from './destination-regions';

export type TripPlannerLeg = {
  flightNo: string;

  originIata: string;

  destinationIata: string;

  scheduledDate: string;

  scheduledTime: string;

  arrivalTime: string;

  departureDatetime: string;

  arrivalDatetime: string;

  layoverMinutes: number | null;

  price: number | null;

  currency: string | null;
};

export type TripPlannerItinerary = {
  legs: TripPlannerLeg[];

  stops: number;

  totalPrice: number | null;

  currencies: string[];
};

export type TripPlannerOption = {
  destinationIata: string;

  outboundDate: string;

  returnDate: string;

  outbound: TripPlannerItinerary;

  return: TripPlannerItinerary;

  totalPrice: number;

  budgetCurrency: string;
};

export type SearchTripItinerariesQuery = {
  originAirport: string;

  destinationAirport?: string;

  tripStartDate?: string;

  tripEndDate?: string;

  outboundDate?: string;

  returnDate?: string;

  outboundFlexDays?: number;

  returnFlexDays?: number;

  maxBudget: number;

  budgetCurrency?: string;

  maxStops?: number;

  minLayoverMinutes?: number;

  maxResults?: number;

  destinationRegion?: DestinationRegion;

  excludeDestinationAirports?: string[];
  locale?: string;
};

export type SearchTripItinerariesResult = {
  found: boolean;

  options: TripPlannerOption[];

  summary?: string;

  destinationsSearched?: number;

  searchedOutboundDates?: string[];

  searchedReturnDates?: string[];

  message?: string;

  appliedFlexDays?: number;
};
