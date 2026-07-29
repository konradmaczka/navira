import { useCallback, useEffect, useState } from 'react';
import { GeoJSON, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import type { LatLngBoundsExpression } from 'leaflet';
import L from 'leaflet';
import type { GeoJsonFeatureCollection } from '../api/offroad';

type Waypoint = { lat: number; lon: number; label: 'Start' | 'End' };

type OffroadMapViewProps = {
  route: GeoJsonFeatureCollection | null;
  onWaypointSet?: (kind: 'start' | 'end', point: { lat: number; lon: number }) => void;
};

type RouteFeatureProps = {
  highway?: string | null;
  surface?: string | null;
  tracktype?: string | null;
};

const SURFACE_LABELS: Record<string, string> = {
  asphalt: 'asphalt',
  concrete: 'concrete',
  paving_stones: 'paving stones',
  sett: 'sett',
  cobblestone: 'cobblestone',
  chipseal: 'chipseal',
  gravel: 'gravel',
  fine_gravel: 'fine gravel',
  compacted: 'compacted gravel',
  pebblestone: 'pebbles',
  dirt: 'dirt',
  ground: 'ground',
  earth: 'earth',
  unpaved: 'unpaved',
  sand: 'sand',
  grass: 'grass',
  grass_paver: 'grass / paver',
  mud: 'mud',
  rock: 'rock',
};

const TRACKTYPE_LABELS: Record<string, string> = {
  grade1: 'very good (grade1)',
  grade2: 'good (grade2)',
  grade3: 'average (grade3)',
  grade4: 'poor (grade4)',
  grade5: 'very poor (grade5)',
};

const HIGHWAY_LABELS: Record<string, string> = {
  track: 'track / dirt road',
  path: 'path',
  bridleway: 'bridleway',
  footway: 'footway',
  residential: 'residential',
  unclassified: 'unclassified',
  tertiary: 'tertiary',
  secondary: 'secondary',
  service: 'service',
  living_street: 'living street',
};

function formatRouteTooltip(props: RouteFeatureProps): string {
  const lines: string[] = [];
  const surface = props.surface?.toLowerCase() ?? null;
  const tracktype = props.tracktype?.toLowerCase() ?? null;
  const highway = props.highway?.toLowerCase() ?? null;

  if (surface) {
    lines.push(`Surface: ${SURFACE_LABELS[surface] ?? surface}`);
  } else if (highway) {
    lines.push(
      `Surface: ${
        highway === 'track' || highway === 'path'
          ? 'dirt / gravel (no surface tag)'
          : 'likely paved'
      }`,
    );
  }

  if (tracktype) {
    lines.push(`Condition: ${TRACKTYPE_LABELS[tracktype] ?? tracktype}`);
  }

  if (highway) {
    lines.push(`Type: ${HIGHWAY_LABELS[highway] ?? highway}`);
  }

  return lines.join('<br/>') || 'No segment details';
}

function RouteFit({ route }: { route: GeoJsonFeatureCollection | null }) {
  const map = useMap();

  useEffect(() => {
    if (!route?.features.length) return;
    const bounds = L.geoJSON(route as unknown as GeoJSON.GeoJsonObject).getBounds();
    if (bounds.isValid()) map.fitBounds(bounds as unknown as LatLngBoundsExpression, { padding: [40, 40] });
  }, [map, route]);

  return null;
}

function MapContextMenu({
  onSetStart,
  onSetEnd,
}: {
  onSetStart: (p: { lat: number; lon: number }) => void;
  onSetEnd: (p: { lat: number; lon: number }) => void;
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; lat: number; lon: number } | null>(null);

  useMapEvents({
    contextmenu: (e) => {
      e.originalEvent.preventDefault();
      setMenu({ x: e.originalEvent.clientX, y: e.originalEvent.clientY, lat: e.latlng.lat, lon: e.latlng.lng });
    },
    click: () => setMenu(null),
    movestart: () => setMenu(null),
  });

  if (!menu) return null;

  return (
    <div className="offroad-map__context-menu" style={{ left: menu.x, top: menu.y }}>
      <button type="button" onClick={() => { onSetStart({ lat: menu.lat, lon: menu.lon }); setMenu(null); }}>
        Set as start
      </button>
      <button type="button" onClick={() => { onSetEnd({ lat: menu.lat, lon: menu.lon }); setMenu(null); }}>
        Set as end
      </button>
    </div>
  );
}

const startIcon = L.divIcon({
  className: '',
  html: '<div class="offroad-map__waypoint offroad-map__waypoint--start">Start</div>',
  iconAnchor: [24, 12],
});

const endIcon = L.divIcon({
  className: '',
  html: '<div class="offroad-map__waypoint offroad-map__waypoint--end">End</div>',
  iconAnchor: [24, 12],
});

export function OffroadMapView({ route, onWaypointSet }: OffroadMapViewProps) {
  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);

  const handleSetStart = useCallback(
    (point: { lat: number; lon: number }) => {
      setWaypoints((prev) => [{ ...point, label: 'Start' }, ...prev.filter((w) => w.label !== 'Start')]);
      onWaypointSet?.('start', point);
    },
    [onWaypointSet],
  );

  const handleSetEnd = useCallback(
    (point: { lat: number; lon: number }) => {
      setWaypoints((prev) => [...prev.filter((w) => w.label !== 'End'), { ...point, label: 'End' }]);
      onWaypointSet?.('end', point);
    },
    [onWaypointSet],
  );

  const onEachRouteFeature = useCallback((feature: GeoJSON.Feature, layer: L.Layer) => {
    const props = (feature.properties ?? {}) as RouteFeatureProps;
    layer.bindTooltip(formatRouteTooltip(props), {
      sticky: true,
      opacity: 0.95,
      className: 'offroad-map__tooltip',
    });
  }, []);

  const startWp = waypoints.find((w) => w.label === 'Start');
  const endWp = waypoints.find((w) => w.label === 'End');

  return (
    <div className="offroad-map">
      <MapContainer center={[50.06, 19.94]} zoom={7} className="map" zoomControl>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />

        <RouteFit route={route} />
        <MapContextMenu onSetStart={handleSetStart} onSetEnd={handleSetEnd} />

        {route && route.features.length > 0 && (
          <GeoJSON
            key={`route-${route.features.length}`}
            data={route as unknown as GeoJSON.GeoJsonObject}
            style={{ color: '#1a73e8', weight: 5, opacity: 0.9 }}
            onEachFeature={onEachRouteFeature}
          />
        )}

        {startWp && <Marker position={[startWp.lat, startWp.lon]} icon={startIcon} />}
        {endWp && <Marker position={[endWp.lat, endWp.lon]} icon={endIcon} />}
      </MapContainer>
    </div>
  );
}
