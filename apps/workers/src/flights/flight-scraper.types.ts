export type ScrapedFlight = {
  sourceId: number;
  sourceFlightId: number;
  flightNo: string;
  scheduledDatetime: Date;
  scheduledDate: string;
  scheduledTime: string;
  expectedDatetime: Date | null;
  airline: string | null;
  airlineIcao: string | null;
  delayed: boolean;
  delay: string | null;
  terminal: string | null;
  checkInNo: string | null;
  gateId: number | null;
  destination: string | null;
  destinationIata: string | null;
  origin: string | null;
  originIata: string | null;
  isCancelled: boolean;
  statusPl: string | null;
  statusEn: string | null;
  price?: number | null;
  currency?: string | null;
};

export type ScrapeResult = {
  flights: ScrapedFlight[];
  sourceUpdatedAt: Date | null;
};
