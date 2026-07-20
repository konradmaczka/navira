import L from 'leaflet';
import { useEffect } from 'react';
import { useMap } from 'react-leaflet';
import { fetchAirports } from '../api/airports';
import type { AirportMapFocus } from '../types/mapFocus';

type MapAirportFocusProps = {
  focus: AirportMapFocus | null;
  requestId: number;
};

async function resolveAirportCoords(
  iata: string,
): Promise<L.LatLng | null> {
  const airports = await fetchAirports({ query: iata, iataOnly: true });
  const airport =
    airports.find((item) => item.iataCode === iata) ?? airports[0];

  if (!airport) {
    return null;
  }

  const lat = Number(airport.latitudeDeg);
  const lng = Number(airport.longitudeDeg);

  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return null;
  }

  return L.latLng(lat, lng);
}

function getScreenBearing(
  map: L.Map,
  from: L.LatLng,
  to: L.LatLng,
): number {
  const start = map.latLngToLayerPoint(from);
  const end = map.latLngToLayerPoint(to);

  return (Math.atan2(end.x - start.x, start.y - end.y) * 180) / Math.PI;
}

const ARROW_SIZE = 16;
const ARROW_TIP_X = ARROW_SIZE / 2;

function createArrowMarker(
  map: L.Map,
  from: L.LatLng,
  to: L.LatLng,
): L.Marker {
  const bearing = getScreenBearing(map, from, to);

  return L.marker(to, {
    icon: L.divIcon({
      className: 'map-route-arrow',
      html: `<div class="map-route-arrow__head" style="transform: rotate(${bearing}deg)"></div>`,
      iconSize: [ARROW_SIZE, ARROW_SIZE],
      iconAnchor: [ARROW_TIP_X, 0],
    }),
    interactive: false,
  });
}

function updateArrowBearing(
  map: L.Map,
  marker: L.Marker,
  from: L.LatLng,
  to: L.LatLng,
): void {
  const bearing = getScreenBearing(map, from, to);
  const head = marker.getElement()?.querySelector('.map-route-arrow__head');

  if (head instanceof HTMLElement) {
    head.style.transform = `rotate(${bearing}deg)`;
  }
}

export function MapAirportFocus({ focus, requestId }: MapAirportFocusProps) {
  const map = useMap();

  useEffect(() => {
    if (!focus) {
      return;
    }

    let cancelled = false;
    let routeLine: L.Polyline | null = null;
    let routeArrow: L.Marker | null = null;
    let routeFrom: L.LatLng | null = null;
    let routeTo: L.LatLng | null = null;

    const syncArrowBearing = () => {
      if (!routeArrow || !routeFrom || !routeTo) {
        return;
      }

      updateArrowBearing(map, routeArrow, routeFrom, routeTo);
    };

    const cleanupRoute = () => {
      map.off('moveend', syncArrowBearing);
      map.off('zoomend', syncArrowBearing);

      if (routeLine) {
        map.removeLayer(routeLine);
        routeLine = null;
      }

      if (routeArrow) {
        map.removeLayer(routeArrow);
        routeArrow = null;
      }

      routeFrom = null;
      routeTo = null;
    };

    void (async () => {
      if (focus.kind === 'single') {
        cleanupRoute();

        const coords = await resolveAirportCoords(focus.iata);

        if (cancelled || !coords) {
          return;
        }

        map.flyTo(coords, 10, { duration: 0.8 });
        return;
      }

      const [fromCoords, toCoords] = await Promise.all([
        resolveAirportCoords(focus.fromIata),
        resolveAirportCoords(focus.toIata),
      ]);

      if (cancelled || !fromCoords || !toCoords) {
        return;
      }

      cleanupRoute();

      routeFrom = fromCoords;
      routeTo = toCoords;

      routeLine = L.polyline([fromCoords, toCoords], {
        color: '#1a73e8',
        weight: 3,
        opacity: 0.9,
      });
      routeArrow = createArrowMarker(map, fromCoords, toCoords);

      map.addLayer(routeLine);
      map.addLayer(routeArrow);
      map.on('moveend', syncArrowBearing);
      map.on('zoomend', syncArrowBearing);
      syncArrowBearing();

      map.flyToBounds(L.latLngBounds([fromCoords, toCoords]), {
        padding: [72, 72],
        maxZoom: 7,
        duration: 0.8,
      });

      map.once('moveend', syncArrowBearing);
    })();

    return () => {
      cancelled = true;
      cleanupRoute();
    };
  }, [focus, requestId, map]);

  return null;
}
