import L from 'leaflet';
import 'leaflet.markercluster';
import { useEffect, useState } from 'react';
import { useMap } from 'react-leaflet';
import { fetchAirports, type Airport } from '../api/airports';
import { airportMarkerIcon } from '../leaflet-icon';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';

type AirportMarkersProps = {
  airports: Airport[];
};

function AirportMarkersLayer({ airports }: AirportMarkersProps) {
  const map = useMap();

  useEffect(() => {
    const cluster = L.markerClusterGroup({
      chunkedLoading: true,
      chunkInterval: 100,
      chunkDelay: 50,
      disableClusteringAtZoom: 13,
    });

    for (const airport of airports) {
      const lat = Number(airport.latitudeDeg);
      const lng = Number(airport.longitudeDeg);

      if (Number.isNaN(lat) || Number.isNaN(lng)) {
        continue;
      }

      const marker = L.marker([lat, lng], { icon: airportMarkerIcon });
      const code = airport.iataCode ?? airport.ident;

      marker.bindPopup(
        `<strong>${airport.name}</strong><br>${code} · ${airport.type}`,
      );
      cluster.addLayer(marker);
    }

    map.addLayer(cluster);

    return () => {
      map.removeLayer(cluster);
    };
  }, [airports, map]);

  return null;
}

function formatBounds(bounds: L.LatLngBounds): string {
  return [
    bounds.getSouth(),
    bounds.getWest(),
    bounds.getNorth(),
    bounds.getEast(),
  ].join(',');
}

export function MapAirports() {
  const map = useMap();
  const [airports, setAirports] = useState<Airport[]>([]);

  useEffect(() => {
    let controller: AbortController | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const loadAirports = () => {
      if (timeout) {
        clearTimeout(timeout);
      }

      timeout = setTimeout(() => {
        controller?.abort();
        controller = new AbortController();

        fetchAirports(
          { bounds: formatBounds(map.getBounds()), type: 'large_airport' },
          controller.signal,
        )
          .then(setAirports)
          .catch((error: unknown) => {
            if (error instanceof DOMException && error.name === 'AbortError') {
              return;
            }

            console.error(error);
          });
      }, 300);
    };

    map.on('moveend', loadAirports);
    loadAirports();

    return () => {
      if (timeout) {
        clearTimeout(timeout);
      }

      controller?.abort();
      map.off('moveend', loadAirports);
    };
  }, [map]);

  if (airports.length === 0) {
    return null;
  }

  return <AirportMarkersLayer airports={airports} />;
}
