import { useState } from 'react';
import { ChatPanel } from './components/ChatPanel';
import { MapView } from './components/MapView';
import { OptionsPanel } from './components/OptionsPanel';
import { TopBar } from './components/TopBar';
import { OffRoadPage } from './pages/OffRoadPage';
import type { AirportMapFocus } from './types/mapFocus';

type AppView = 'flights' | 'offroad';

function App() {
  const [activeView, setActiveView] = useState<AppView>('offroad');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [startLocation, setStartLocation] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [airportFocus, setAirportFocus] = useState<AirportMapFocus | null>(null);
  const [airportFocusRequestId, setAirportFocusRequestId] = useState(0);

  const handleAirportFocus = (focus: AirportMapFocus) => {
    setAirportFocus(focus);
    setAirportFocusRequestId((id) => id + 1);
  };

  return (
    <div className="app-layout">
      {activeView === 'flights' && (
        <TopBar
          startLocation={startLocation}
          startDate={startDate}
          endDate={endDate}
          onStartLocationChange={setStartLocation}
          onStartDateChange={setStartDate}
          onEndDateChange={setEndDate}
        />
      )}
      <div className="app-main">
        <nav className="app-nav">
          <button
            type="button"
            className={`app-nav__btn${activeView === 'flights' ? ' app-nav__btn--active' : ''}`}
            onClick={() => setActiveView('flights')}
            title="Flights"
            aria-label="Flights view"
          >
            ✈
          </button>
          <button
            type="button"
            className={`app-nav__btn${activeView === 'offroad' ? ' app-nav__btn--active' : ''}`}
            onClick={() => setActiveView('offroad')}
            title="Offroad planner"
            aria-label="Offroad route planner"
          >
            🗺
          </button>
        </nav>

        {activeView === 'flights' && (
          <>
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
          </>
        )}

        {activeView === 'offroad' && <OffRoadPage />}
      </div>
    </div>
  );
}

export default App;
