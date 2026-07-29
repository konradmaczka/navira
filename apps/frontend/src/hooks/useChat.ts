import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createChatSession,
  deleteChatSession,
  fetchChatMessages,
  fetchChatSessions,
  streamChatMessage,
  type ChatMessage,
  type ChatSession,
  type TripContext,
} from '../api/chat';

type UiMessage = ChatMessage & {
  streaming?: boolean;
  activeTool?: string | null;
};

const TOOL_LABELS: Record<string, string> = {
  search_airports: 'Searching airports…',
  search_flights: 'Searching flights…',
  search_trip_itineraries: 'Planning trip…',
  find_route: 'Finding route…',
  web_search: 'Searching the web…',
  transfer_to_airports_agent: 'Checking airports…',
  transfer_to_flights_agent: 'Checking flights…',
  transfer_to_routing_agent: 'Planning route…',
  transfer_to_planner_agent: 'Planning trip…',
  transfer_to_general_agent: 'Looking up info…',
};

const ACTIVE_SESSION_STORAGE_KEY = 'Navira:activeChatSessionId';

function withRequestLocale(context: TripContext | null): TripContext | undefined {
  if (!context && typeof navigator === 'undefined') {
    return undefined;
  }

  return {
    ...(context ?? {}),
    locale: context?.locale ?? navigator.language,
  };
}

function readStoredSessionId(): string | null {
  return sessionStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
}

function writeStoredSessionId(sessionId: string | null): void {
  if (sessionId) {
    sessionStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, sessionId);
    return;
  }

  sessionStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
}

function resolveActiveSessionId(
  loadedSessions: ChatSession[],
  preferredSessionId: string | null,
): string | null {
  if (
    preferredSessionId &&
    loadedSessions.some((session) => session.id === preferredSessionId)
  ) {
    return preferredSessionId;
  }

  return loadedSessions[0]?.id ?? null;
}

export function useChat(tripContext?: TripContext) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    readStoredSessionId(),
  );
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeSessionIdRef = useRef(activeSessionId);
  const tripContextRef = useRef(tripContext);

  activeSessionIdRef.current = activeSessionId;
  tripContextRef.current = tripContext;

  useEffect(() => {
    writeStoredSessionId(activeSessionId);
  }, [activeSessionId]);

  const loadSessions = useCallback(async (signal?: AbortSignal) => {
    const loadedSessions = await fetchChatSessions(signal);
    setSessions(loadedSessions);
    return loadedSessions;
  }, []);

  const loadMessages = useCallback(async (sessionId: string, signal?: AbortSignal) => {
    setIsLoadingMessages(true);
    setError(null);

    try {
      const loadedMessages = await fetchChatMessages(sessionId, signal);
      setMessages(loadedMessages);
    } catch {
      setError('Failed to load messages');
      setMessages([]);
    } finally {
      setIsLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        let loadedSessions = await loadSessions(controller.signal);

        if (controller.signal.aborted) {
          return;
        }

        if (loadedSessions.length === 0) {
          const createdSession = await createChatSession(controller.signal);
          loadedSessions = [createdSession];
          setSessions(loadedSessions);
        }

        if (controller.signal.aborted) {
          return;
        }

        const sessionId = resolveActiveSessionId(
          loadedSessions,
          readStoredSessionId() ?? activeSessionIdRef.current,
        );
        setActiveSessionId(sessionId);

        if (sessionId) {
          await loadMessages(sessionId, controller.signal);
        }
      } catch {
        if (!controller.signal.aborted) {
          setError('Failed to load threads');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingSessions(false);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [loadMessages, loadSessions]);

  const selectSession = useCallback(
    async (sessionId: string) => {
      if (sessionId === activeSessionId || isStreaming) {
        return;
      }

      abortRef.current?.abort();
      setActiveSessionId(sessionId);
      await loadMessages(sessionId);
    },
    [activeSessionId, isStreaming, loadMessages],
  );

  const createSession = useCallback(async () => {
    if (isStreaming) {
      return;
    }

    setError(null);

    try {
      const session = await createChatSession();
      setSessions((current) => [session, ...current]);
      setActiveSessionId(session.id);
      setMessages([]);
    } catch {
      setError('Failed to create thread');
    }
  }, [isStreaming]);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      if (isStreaming) {
        return;
      }

      setError(null);

      try {
        await deleteChatSession(sessionId);

        const remainingSessions = sessions.filter(
          (session) => session.id !== sessionId,
        );
        setSessions(remainingSessions);

        if (activeSessionId !== sessionId) {
          return;
        }

        const nextSessionId = remainingSessions[0]?.id ?? null;

        if (nextSessionId) {
          setActiveSessionId(nextSessionId);
          await loadMessages(nextSessionId);
          return;
        }

        const createdSession = await createChatSession();
        setSessions([createdSession]);
        setActiveSessionId(createdSession.id);
        setMessages([]);
      } catch {
        setError('Failed to delete thread');
      }
    },
    [activeSessionId, isStreaming, loadMessages, sessions],
  );

  const runStream = useCallback(
    async (
      sessionId: string,
      assistantMessageId: string,
      options: { message?: string; retry?: boolean; userMessageId?: string },
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        await streamChatMessage({
          sessionId,
          message: options.message,
          retry: options.retry,
          context: withRequestLocale(tripContextRef.current),
          signal: controller.signal,
          onToken: (content) => {
            setMessages((current) =>
              current.map((entry) =>
                entry.id === assistantMessageId
                  ? { ...entry, content: entry.content + content, activeTool: null }
                  : entry,
              ),
            );
          },
          onToolStart: (name) => {
            setMessages((current) =>
              current.map((entry) =>
                entry.id === assistantMessageId
                  ? {
                      ...entry,
                      activeTool: TOOL_LABELS[name] ?? `Using ${name}…`,
                    }
                  : entry,
              ),
            );
          },
          onToolEnd: () => {
            setMessages((current) =>
              current.map((entry) =>
                entry.id === assistantMessageId
                  ? { ...entry, activeTool: null }
                  : entry,
              ),
            );
          },
          onDone: () => {
            setMessages((current) =>
              current.map((entry) =>
                entry.id === assistantMessageId
                  ? { ...entry, streaming: false, activeTool: null }
                  : entry,
              ),
            );
            void loadSessions().then((loadedSessions) => {
              setSessions(loadedSessions);
            });
          },
          onError: (streamError) => {
            setError(streamError);
            setMessages((current) =>
              current.filter((entry) => entry.id !== assistantMessageId),
            );
          },
        });
      } catch {
        if (!controller.signal.aborted) {
          setError(
            options.retry
              ? 'Failed to retry response'
              : 'Failed to send message',
          );
          setMessages((current) =>
            current.filter((entry) => {
              if (entry.id === assistantMessageId) {
                return false;
              }

              if (options.userMessageId && entry.id === options.userMessageId) {
                return false;
              }

              return true;
            }),
          );
        }
      } finally {
        setIsStreaming(false);
      }
    },
    [loadSessions],
  );

  const sendMessage = useCallback(
    async (message: string) => {
      const trimmed = message.trim();

      if (!trimmed || !activeSessionId || isStreaming) {
        return;
      }

      const sessionId = activeSessionId;
      const userMessageId = crypto.randomUUID();
      const assistantMessageId = crypto.randomUUID();

      setError(null);
      setIsStreaming(true);

      setMessages((current) => [
        ...current,
        {
          id: userMessageId,
          role: 'user',
          content: trimmed,
          createdAt: new Date().toISOString(),
        },
        {
          id: assistantMessageId,
          role: 'assistant',
          content: '',
          createdAt: new Date().toISOString(),
          streaming: true,
          activeTool: null,
        },
      ]);

      await runStream(sessionId, assistantMessageId, {
        message: trimmed,
        userMessageId,
      });
    },
    [activeSessionId, isStreaming, runStream],
  );

  const retryLastMessage = useCallback(async () => {
    if (!activeSessionId || isStreaming) {
      return;
    }

    const lastUserMessage = [...messages].reverse().find((entry) => entry.role === 'user');

    if (!lastUserMessage) {
      return;
    }

    const sessionId = activeSessionId;
    const assistantMessageId = crypto.randomUUID();

    setError(null);
    setIsStreaming(true);

    setMessages((current) => {
      const withoutLastAssistant = [...current];

      if (withoutLastAssistant.at(-1)?.role === 'assistant') {
        withoutLastAssistant.pop();
      }

      return [
        ...withoutLastAssistant,
        {
          id: assistantMessageId,
          role: 'assistant',
          content: '',
          createdAt: new Date().toISOString(),
          streaming: true,
          activeTool: null,
        },
      ];
    });

    await runStream(sessionId, assistantMessageId, { retry: true });
  }, [activeSessionId, isStreaming, messages, runStream]);

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setMessages((current) =>
      current.map((entry) =>
        entry.streaming ? { ...entry, streaming: false, activeTool: null } : entry,
      ),
    );
  }, []);

  return {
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
  };
}
