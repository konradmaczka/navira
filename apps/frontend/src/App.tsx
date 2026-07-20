import { useState } from 'react';
import { ChatPanel } from './components/ChatPanel';
import { MapView } from './components/MapView';
import { OptionsPanel } from './components/OptionsPanel';
import { TopBar } from './components/TopBar';
import type { AirportMapFocus } from './types/mapFocus';

function App() {
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [startLocation, setStartLocation] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [airportFocus, setAirportFocus] = useState<AirportMapFocus | null>(null);
  const [airportFocusRequestId, setAirportFocusRequestId] = useState(0);

  const handleAirportFocus = (focus: AirportMapFocus) => {
    setAirportFocus(focus);
    setAirportFocusRequestId((requestId) => requestId + 1);
  };

  return (
    <div className="app-layout">
      <TopBar
        startLocation={startLocation}
        startDate={startDate}
        endDate={endDate}
        onStartLocationChange={setStartLocation}
        onStartDateChange={setStartDate}
        onEndDateChange={setEndDate}
      />
      <div className="app-main">
        <OptionsPanel
          open={optionsOpen}
          onToggle={() => setOptionsOpen((prev) => !prev)}
        />
        <main className="app-map">
          <MapView
            airportFocus={airportFocus}
            airportFocusRequestId={airportFocusRequestId}
          />
        </main>
        <ChatPanel
          onAirportFocus={handleAirportFocus}
          tripContext={{
            startLocation: startLocation || undefined,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
          }}
        />
      </div>
    </div>
  );
}

export default App;
