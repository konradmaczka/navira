import { useEffect, useState } from 'react';
import { MapContainer, TileLayer } from 'react-leaflet';
import { MapAirports } from './AirportMarkers';
import { MapAirportFocus } from './MapAirportFocus';
import type { AirportMapFocus } from '../types/mapFocus';
import 'leaflet/dist/leaflet.css';

type MapViewProps = {
  airportFocus?: AirportMapFocus | null;
  airportFocusRequestId?: number;
};

export function MapView({
  airportFocus = null,
  airportFocusRequestId = 0,
}: MapViewProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return null;
  }

  return (
    <MapContainer
      center={[50.0647, 19.945]}
      zoom={10}
      className="map"
      zoomControl
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapAirports />
      <MapAirportFocus
        focus={airportFocus}
        requestId={airportFocusRequestId}
      />
    </MapContainer>
  );
}
