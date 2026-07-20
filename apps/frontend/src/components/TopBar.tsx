import { useEffect, useState } from 'react';
import { fetchAirports, type Airport } from '../api/airports';

type TopBarProps = {
  startLocation: string;
  startDate: string;
  endDate: string;
  onStartLocationChange: (value: string) => void;
  onStartDateChange: (value: string) => void;
  onEndDateChange: (value: string) => void;
};

export function TopBar({
  startLocation,
  startDate,
  endDate,
  onStartLocationChange,
  onStartDateChange,
  onEndDateChange,
}: TopBarProps) {
  const [airports, setAirports] = useState<Airport[]>([]);

  useEffect(() => {
    fetchAirports({ iataOnly: true, scheduledOnly: true })
      .then(setAirports)
      .catch(console.error);
  }, []);

  return (
    <header className="top-bar">
      <label className="top-bar__field">
        <span className="top-bar__label">Miejsce startu</span>
        <select
          className="top-bar__input"
          value={startLocation}
          onChange={(e) => onStartLocationChange(e.target.value)}
        >
          <option value="">Wybierz lotnisko</option>
          {airports.map((airport) => (
            <option key={airport.id} value={airport.ident}>
              {airport.name}
              {airport.iataCode ? ` (${airport.iataCode})` : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="top-bar__field">
        <span className="top-bar__label">Data startu</span>
        <input
          className="top-bar__input"
          type="date"
          value={startDate}
          onChange={(e) => onStartDateChange(e.target.value)}
        />
      </label>
      <label className="top-bar__field">
        <span className="top-bar__label">Data powrotu</span>
        <input
          className="top-bar__input"
          type="date"
          value={endDate}
          onChange={(e) => onEndDateChange(e.target.value)}
        />
      </label>
    </header>
  );
}
