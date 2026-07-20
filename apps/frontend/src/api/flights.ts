export type FlightDestinationLabel = {
  destination: string;
  destinationIata: string;
};

export async function fetchFlightDestinations(
  signal?: AbortSignal,
): Promise<FlightDestinationLabel[]> {
  const response = await fetch('/api/flights/destinations', { signal });

  if (!response.ok) {
    throw new Error('Failed to fetch flight destinations');
  }

  return response.json();
}
