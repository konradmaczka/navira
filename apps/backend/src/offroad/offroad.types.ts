export type LatLon = { lat: number; lon: number };

export type RoadSegmentDto = {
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

export type RouteSurfaceShare = {
  label: string;
  percent: number;
  distanceKm: number;
};

export type RouteDto = {
  route: GeoJsonFeatureCollection;
  distanceKm: number;
  durationEstimateMin: number;
  segmentCount: number;
  surfaceBreakdown: RouteSurfaceShare[];
};

export type BboxQuery = {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
};

export type RouteQuery = {
  start: LatLon;
  end: LatLon;
};

type RawRoadRow = {
  id: string;
  highway: string;
  surface: string | null;
  tracktype: string | null;
  geometry: string;
};

type RawRouteRow = {
  seq: number;
  edge: bigint;
  cost: number;
  length_m: number;
  geometry: string;
  highway: string;
  surface: string | null;
  tracktype: string | null;
};

type RawVertexRow = {
  id: bigint;
};

export type { RawRoadRow, RawRouteRow, RawVertexRow };
