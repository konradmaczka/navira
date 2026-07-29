export type RoadSegment = {
  id: string;
  highway: string;
  surface: string | null;
  tracktype: string | null;
  geometry: GeoJsonLineString;
};

export type GeoJsonLineString = {
  type: 'LineString';
  coordinates: [number, number][];
};

export type GeoJsonFeature = {
  type: 'Feature';
  properties: Record<string, unknown>;
  geometry: GeoJsonLineString;
};

export type GeoJsonFeatureCollection = {
  type: 'FeatureCollection';
  features: GeoJsonFeature[];
};

export type RouteResult = {
  found: boolean;
  route?: GeoJsonFeatureCollection;
  distanceKm?: number;
  durationEstimateMin?: number;
  segmentCount?: number;
};

export async function fetchRoadsInBbox(
  minLon: number,
  minLat: number,
  maxLon: number,
  maxLat: number,
  signal?: AbortSignal,
): Promise<RoadSegment[]> {
  const params = new URLSearchParams({
    minLon: minLon.toString(),
    minLat: minLat.toString(),
    maxLon: maxLon.toString(),
    maxLat: maxLat.toString(),
  });

  const response = await fetch(`/api/offroad/roads?${params}`, { signal });

  if (!response.ok) {
    throw new Error('Failed to fetch offroad roads');
  }

  return response.json();
}

export async function fetchOffroadStatus(): Promise<{ hasData: boolean }> {
  const response = await fetch('/api/offroad/status');

  if (!response.ok) {
    return { hasData: false };
  }

  return response.json();
}

export async function planRoute(
  start: { lat: number; lon: number },
  end: { lat: number; lon: number },
): Promise<RouteResult> {
  const response = await fetch('/api/offroad/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ start, end }),
  });

  if (!response.ok) {
    throw new Error('Failed to plan route');
  }

  return response.json();
}

export function downloadGpxUrl(route: GeoJsonFeatureCollection, name?: string): string {
  const blob = new Blob(
    [JSON.stringify({ route, name })],
    { type: 'application/json' },
  );

  return URL.createObjectURL(blob);
}

export async function downloadGpx(
  route: GeoJsonFeatureCollection,
  name?: string,
): Promise<void> {
  const response = await fetch('/api/offroad/route/gpx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ route, name }),
  });

  if (!response.ok) {
    throw new Error('Failed to download GPX');
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `offroad-${Date.now()}.gpx`;
  a.click();
  URL.revokeObjectURL(url);
}

export type OffroadChatSession = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type OffroadChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
};

export type OffroadRouteState = {
  route: GeoJsonFeatureCollection;
  distanceKm: number;
  durationEstimateMin: number;
};

export type OffroadSessionMessages = {
  messages: OffroadChatMessage[];
  route: OffroadRouteState | null;
};

export async function fetchOffroadSessions(signal?: AbortSignal): Promise<OffroadChatSession[]> {
  const response = await fetch('/api/offroad/chat/sessions', { signal });

  if (!response.ok) throw new Error('Failed to fetch sessions');

  return response.json();
}

export async function createOffroadSession(signal?: AbortSignal): Promise<OffroadChatSession> {
  const response = await fetch('/api/offroad/chat/sessions', { method: 'POST', signal });

  if (!response.ok) throw new Error('Failed to create session');

  return response.json();
}

export async function deleteOffroadSession(sessionId: string): Promise<void> {
  const response = await fetch(`/api/offroad/chat/sessions/${sessionId}`, { method: 'DELETE' });

  if (!response.ok) throw new Error('Failed to delete session');
}

export async function fetchOffroadMessages(
  sessionId: string,
  signal?: AbortSignal,
): Promise<OffroadSessionMessages> {
  const response = await fetch(`/api/offroad/chat/sessions/${sessionId}/messages`, { signal });

  if (!response.ok) throw new Error('Failed to fetch messages');

  return response.json();
}

export async function clearOffroadSessionRoute(sessionId: string): Promise<void> {
  const response = await fetch(`/api/offroad/chat/sessions/${sessionId}/route`, {
    method: 'DELETE',
  });

  if (!response.ok) throw new Error('Failed to clear route');
}

type StreamOffroadMessageOptions = {
  sessionId: string;
  message?: string;
  retry?: boolean;
  signal?: AbortSignal;
  onToken: (content: string) => void;
  onToolStart: (name: string) => void;
  onToolEnd: () => void;
  onRoute: (data: { route: GeoJsonFeatureCollection; distanceKm: number; durationEstimateMin: number }) => void;
  onDone: () => void;
  onError: (message: string) => void;
};

export async function streamOffroadMessage(options: StreamOffroadMessageOptions): Promise<void> {
  const { sessionId, message, retry, signal, onToken, onToolStart, onToolEnd, onRoute, onDone, onError } = options;

  const response = await fetch(`/api/offroad/chat/sessions/${sessionId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ message, retry }),
    signal,
  });

  if (!response.ok) {
    onError('Failed to send message');
    return;
  }

  const reader = response.body?.getReader();

  if (!reader) {
    onError('No response body');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();

    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';

    for (const part of parts) {
      if (!part.trim()) continue;

      let eventType = 'message';
      let data = '';

      for (const line of part.split('\n')) {
        if (line.startsWith('event: ')) eventType = line.slice(7);
        else if (line.startsWith('data: ')) data = line.slice(6);
      }

      if (!data) continue;

      const parsed = JSON.parse(data) as {
        content?: string;
        message?: string;
        name?: string;
        route?: GeoJsonFeatureCollection;
        distanceKm?: number;
        durationEstimateMin?: number;
      };

      if (eventType === 'token' && parsed.content) onToken(parsed.content);
      else if (eventType === 'tool_start' && parsed.name) onToolStart(parsed.name);
      else if (eventType === 'tool_end') onToolEnd();
      else if (eventType === 'route' && parsed.route) {
        onRoute({
          route: parsed.route,
          distanceKm: parsed.distanceKm ?? 0,
          durationEstimateMin: parsed.durationEstimateMin ?? 0,
        });
      } else if (eventType === 'done') onDone();
      else if (eventType === 'error') onError(parsed.message ?? 'Unknown error');
    }
  }
}
