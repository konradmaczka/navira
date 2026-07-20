export type Airport = {
  id: number;
  ident: string;
  name: string;
  latitudeDeg: string;
  longitudeDeg: string;
  iataCode: string | null;
  type: string;
};

export type FetchAirportsParams = {
  query?: string;
  country?: string;
  iataOnly?: boolean;
  scheduledOnly?: boolean;
  bounds?: string;
  type?: string;
};

export async function fetchAirports(
  params?: FetchAirportsParams,
  signal?: AbortSignal,
): Promise<Airport[]> {
  const searchParams = new URLSearchParams();

  if (params?.query) {
    searchParams.set('query', params.query);
  }

  if (params?.country) {
    searchParams.set('country', params.country);
  }

  if (params?.iataOnly) {
    searchParams.set('iataOnly', 'true');
  }

  if (params?.scheduledOnly) {
    searchParams.set('scheduledOnly', 'true');
  }

  if (params?.bounds) {
    searchParams.set('bounds', params.bounds);
  }

  if (params?.type) {
    searchParams.set('type', params.type);
  }

  const query = searchParams.toString();
  const response = await fetch(`/api/airports${query ? `?${query}` : ''}`, {
    signal,
  });

  if (!response.ok) {
    throw new Error('Failed to fetch airports');
  }

  return response.json();
}
