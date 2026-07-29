import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { downloadGpx, fetchOffroadStatus, type GeoJsonFeatureCollection } from '../api/offroad';
import { useOffroadChat } from '../hooks/useOffroadChat';
import { OffroadMapView } from '../components/OffRoadMapView';

const TOOL_LABELS: Record<string, string> = {
  geocode_location: 'Szukam lokalizacji…',
  plan_offroad_route: 'Wyznaczam trasę…',
  export_route_gpx: 'Generuję GPX…',
};

export function OffRoadPage() {
  const [message, setMessage] = useState('');
  const [hasData, setHasData] = useState<boolean | null>(null);
  const [gpxDownloading, setGpxDownloading] = useState(false);
  const [sessionToDelete, setSessionToDelete] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const {
    sessions,
    activeSessionId,
    messages,
    isLoadingSessions,
    isLoadingMessages,
    isStreaming,
    error,
    activeRoute,
    selectSession,
    createSession,
    deleteSession,
    sendMessage,
    retryLastMessage,
    stopStreaming,
    clearRoute,
  } = useOffroadChat();

  useEffect(() => {
    void fetchOffroadStatus().then((s) => setHasData(s.hasData));
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) return;
    setMessage('');
    void sendMessage(trimmed);
  };

  const handleGpxDownload = async () => {
    if (!activeRoute) return;
    setGpxDownloading(true);

    try {
      await downloadGpx(activeRoute.route as GeoJsonFeatureCollection, 'Trasa offroad');
    } catch {
      /* ignore */
    } finally {
      setGpxDownloading(false);
    }
  };

  const handleConfirmDelete = () => {
    if (!sessionToDelete) return;
    const id = sessionToDelete;
    setSessionToDelete(null);
    void deleteSession(id);
  };

  return (
    <div className="offroad-page">
      <div className="offroad-page__map">
        <OffroadMapView route={activeRoute?.route as GeoJsonFeatureCollection | null ?? null} />

        {hasData === false && (
          <div className="offroad-page__no-data">
            Brak danych — uruchom import: <code>pnpm osm:import</code>
          </div>
        )}

        {activeRoute && (
          <div className="offroad-page__route-bar">
            <span className="offroad-page__route-info">
              {activeRoute.distanceKm} km · ~{activeRoute.durationEstimateMin} min
            </span>
            <button
              type="button"
              className="offroad-page__gpx-btn"
              onClick={() => void handleGpxDownload()}
              disabled={gpxDownloading}
            >
              {gpxDownloading ? 'Pobieranie…' : 'Pobierz GPX'}
            </button>
            <button
              type="button"
              className="offroad-page__clear-btn"
              onClick={clearRoute}
              aria-label="Usuń trasę z mapy"
            >
              ×
            </button>
          </div>
        )}
      </div>

      <aside className="offroad-page__chat">
        <div className="chat-panel__threads">
          <div className="chat-panel__threads-list">
            {isLoadingSessions ? (
              <span className="chat-panel__threads-empty">Ładowanie…</span>
            ) : (
              sessions.map((session) => (
                <div
                  key={session.id}
                  className={`chat-panel__thread-item${session.id === activeSessionId ? ' chat-panel__thread-item--active' : ''}`}
                >
                  <button
                    type="button"
                    className="chat-panel__thread"
                    onClick={() => void selectSession(session.id)}
                    disabled={isStreaming}
                    title={session.title}
                  >
                    {session.title}
                  </button>
                  <button
                    type="button"
                    className="chat-panel__thread-delete"
                    onClick={() => setSessionToDelete(session.id)}
                    disabled={isStreaming}
                    aria-label={`Usuń wątek ${session.title}`}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
          <button
            type="button"
            className="chat-panel__thread-new"
            onClick={() => void createSession()}
            disabled={isStreaming}
            aria-label="Nowy wątek"
          >
            +
          </button>
        </div>

        <div className="chat-panel__messages">
          {isLoadingMessages ? (
            <p className="chat-panel__placeholder">Ładowanie wiadomości…</p>
          ) : messages.length === 0 ? (
            <p className="chat-panel__placeholder">
              Napisz gdzie chcesz jechać, np.:<br />
              <em>"Zaplanuj trasę offroad z Krakowa do Giblraltaru"</em>
            </p>
          ) : (
            <div className="chat-panel__messages-list">
              {messages.map((entry, index) => {
                const isLastAssistant =
                  entry.role === 'assistant' &&
                  index === messages.length - 1 &&
                  !entry.streaming;

                return (
                  <div
                    key={entry.id}
                    className={`chat-panel__message chat-panel__message--${entry.role}`}
                  >
                    <div className="chat-panel__message-content">
                      {entry.role === 'assistant' ? (
                        <div className="chat-panel__markdown">
                          {entry.activeTool && (
                            <p className="chat-panel__tool-status">
                              {TOOL_LABELS[entry.activeTool] ?? entry.activeTool}
                            </p>
                          )}
                          {(entry.content || !entry.streaming) && (
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {entry.content}
                            </ReactMarkdown>
                          )}
                          {entry.streaming && !entry.activeTool && !entry.content && (
                            <span className="chat-panel__thinking">Myślę…</span>
                          )}
                          {entry.streaming && entry.content && (
                            <span className="chat-panel__cursor">▍</span>
                          )}
                          {isLastAssistant && (
                            <button
                              type="button"
                              className="chat-panel__retry"
                              onClick={() => void retryLastMessage()}
                              disabled={isStreaming}
                            >
                              Ponów
                            </button>
                          )}
                        </div>
                      ) : (
                        entry.content
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {error && <p className="chat-panel__error">{error}</p>}

        <form className="chat-panel__form" onSubmit={handleSubmit}>
          <input
            className="chat-panel__input"
            type="text"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Opisz trasę lub zapytaj o offroad…"
            disabled={!activeSessionId || isStreaming}
          />
          <button
            className="chat-panel__send"
            type={isStreaming ? 'button' : 'submit'}
            onClick={isStreaming ? stopStreaming : undefined}
            disabled={!activeSessionId}
          >
            {isStreaming ? 'Stop' : 'Wyślij'}
          </button>
        </form>

        {sessionToDelete && (
          <div className="chat-panel__confirm-overlay">
            <div className="chat-panel__confirm">
              <p className="chat-panel__confirm-text">Czy chcesz usunąć konwersację?</p>
              <div className="chat-panel__confirm-actions">
                <button type="button" className="chat-panel__confirm-cancel" onClick={() => setSessionToDelete(null)}>
                  Nie
                </button>
                <button type="button" className="chat-panel__confirm-delete" onClick={handleConfirmDelete}>
                  Tak
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
