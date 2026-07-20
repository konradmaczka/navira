import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { TripContext } from '../api/chat';
import { fetchFlightDestinations, type FlightDestinationLabel } from '../api/flights';
import { useChat } from '../hooks/useChat';
import type { AirportMapFocus } from '../types/mapFocus';
import { linkifyAirports } from '../utils/linkifyAirports';

function urlTransform(url: string): string {
  if (url.startsWith('airport:') || url.startsWith('route:')) {
    return url;
  }

  return defaultUrlTransform(url);
}

type ChatPanelProps = {
  tripContext?: TripContext;
  onAirportFocus?: (focus: AirportMapFocus) => void;
};

const DEFAULT_CHAT_WIDTH = 420;
const MIN_CHAT_WIDTH = 240;
const MAX_CHAT_WIDTH_RATIO = 0.75;
const COLLAPSE_THRESHOLD = 48;

export function ChatPanel({ tripContext, onAirportFocus }: ChatPanelProps) {
  const [message, setMessage] = useState('');
  const [sessionToDelete, setSessionToDelete] = useState<string | null>(null);
  const [flightDestinations, setFlightDestinations] = useState<
    FlightDestinationLabel[]
  >([]);
  const [width, setWidth] = useState(DEFAULT_CHAT_WIDTH);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const {
    sessions,
    activeSessionId,
    messages,
    isLoadingSessions,
    isLoadingMessages,
    isStreaming,
    error,
    selectSession,
    createSession,
    deleteSession,
    sendMessage,
    retryLastMessage,
    stopStreaming,
  } = useChat(tripContext);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  useEffect(() => {
    const controller = new AbortController();

    void fetchFlightDestinations(controller.signal)
      .then(setFlightDestinations)
      .catch(() => {
        if (!controller.signal.aborted) {
          setFlightDestinations([]);
        }
      });

    return () => {
      controller.abort();
    };
  }, []);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmed = message.trim();

    if (!trimmed) {
      return;
    }

    setMessage('');
    void sendMessage(trimmed);
  };

  const handleConfirmDelete = () => {
    if (!sessionToDelete) {
      return;
    }

    const sessionId = sessionToDelete;
    setSessionToDelete(null);
    void deleteSession(sessionId);
  };

  const handleResizeStart = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();

    const startX = event.clientX;
    const startWidth = width;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const maxWidth = Math.floor(window.innerWidth * MAX_CHAT_WIDTH_RATIO);
      const nextWidth = Math.min(
        maxWidth,
        Math.max(0, startWidth + (startX - moveEvent.clientX)),
      );
      setWidth(nextWidth);
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';

      setWidth((current) => {
        const resolvedWidth =
          current < COLLAPSE_THRESHOLD ? 0 : Math.max(current, MIN_CHAT_WIDTH);
        window.dispatchEvent(new Event('resize'));
        return resolvedWidth;
      });
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const isOpen = width > 0;

  return (
    <aside
      className={`chat-panel${isOpen ? ' chat-panel--open' : ' chat-panel--collapsed'}`}
      style={{ width: isOpen ? width : undefined }}
    >
      <div
        className="chat-panel__resize-handle"
        onMouseDown={handleResizeStart}
        role="separator"
        aria-orientation="vertical"
        aria-label="Zmień szerokość panelu chatu"
      />
      {isOpen && (
        <div className="chat-panel__content">
          <div className="chat-panel__threads">
            <div className="chat-panel__threads-list">
              {isLoadingSessions ? (
                <span className="chat-panel__threads-empty">Ładowanie…</span>
              ) : (
                sessions.map((session) => (
                  <div
                    key={session.id}
                    className={`chat-panel__thread-item${
                      session.id === activeSessionId
                        ? ' chat-panel__thread-item--active'
                        : ''
                    }`}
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
              <p className="chat-panel__placeholder">Napisz pierwszą wiadomość</p>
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
                            <p className="chat-panel__tool-status">{entry.activeTool}</p>
                          )}
                          {(entry.content || !entry.streaming) && (
                            <ReactMarkdown
                              remarkPlugins={[remarkGfm]}
                              urlTransform={urlTransform}
                              components={{
                                a: ({ href, children }) => {
                                  if (href?.startsWith('route:')) {
                                    const [, fromIata, toIata] = href.split(':');

                                    if (!fromIata || !toIata) {
                                      return <span>{children}</span>;
                                    }

                                    return (
                                      <button
                                        type="button"
                                        className="chat-panel__airport-link"
                                        onClick={(event) => {
                                          event.preventDefault();
                                          event.stopPropagation();
                                          onAirportFocus?.({
                                            kind: 'route',
                                            fromIata,
                                            toIata,
                                          });
                                        }}
                                      >
                                        {children}
                                      </button>
                                    );
                                  }

                                  if (href?.startsWith('airport:')) {
                                    const iata = href.slice('airport:'.length);

                                    return (
                                      <button
                                        type="button"
                                        className="chat-panel__airport-link"
                                        onClick={(event) => {
                                          event.preventDefault();
                                          event.stopPropagation();
                                          onAirportFocus?.({
                                            kind: 'single',
                                            iata,
                                          });
                                        }}
                                      >
                                        {children}
                                      </button>
                                    );
                                  }

                                  return (
                                    <a
                                      href={href}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    >
                                      {children}
                                    </a>
                                  );
                                },
                              }}
                            >
                              {linkifyAirports(entry.content, flightDestinations)}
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
              placeholder="Napisz wiadomość..."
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
                <p className="chat-panel__confirm-text">
                  Czy chcesz usunąć konwersację?
                </p>
                <div className="chat-panel__confirm-actions">
                  <button
                    type="button"
                    className="chat-panel__confirm-cancel"
                    onClick={() => setSessionToDelete(null)}
                  >
                    Nie
                  </button>
                  <button
                    type="button"
                    className="chat-panel__confirm-delete"
                    onClick={handleConfirmDelete}
                  >
                    Tak
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
