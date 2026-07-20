export type ScrapedTour = {
  sourceId: string;
  title: string;
  offerType: string | null;
  destinationCountry: string | null;
  destinationRegion: string | null;
  destinationCity: string | null;
  departureCity: string | null;
  departureAirport: string | null;
  departureDate: Date | null;
  returnDate: Date | null;
  durationDays: number | null;
  price: number | null;
  pricePerPerson: number | null;
  currency: string | null;
  mealType: string | null;
  hotelRating: number | null;
  transportType: string | null;
  offerUrl: string;
  imageUrl: string | null;
};

export type ScrapeResult = {
  tours: ScrapedTour[];
  sourceUpdatedAt: Date | null;
};
