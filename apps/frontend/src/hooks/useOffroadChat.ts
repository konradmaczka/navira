import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearOffroadSessionRoute,
  createOffroadSession,
  deleteOffroadSession,
  fetchOffroadMessages,
  fetchOffroadSessions,
  streamOffroadMessage,
  type OffroadChatMessage,
  type OffroadChatSession,
  type OffroadRouteState,
} from '../api/offroad';

type UiMessage = OffroadChatMessage & {
  streaming?: boolean;
  activeTool?: string | null;
};

const TOOL_LABELS: Record<string, string> = {
  geocode_location: 'Szukam lokalizacji…',
  plan_offroad_route: 'Wyznaczam trasę…',
  export_route_gpx: 'Generuję GPX…',
};

const STORAGE_KEY = 'Navira:activeOffroadSessionId';

export function useOffroadChat() {
  const [sessions, setSessions] = useState<OffroadChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    () => sessionStorage.getItem(STORAGE_KEY),
  );
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<OffroadRouteState | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeSessionIdRef = useRef(activeSessionId);

  activeSessionIdRef.current = activeSessionId;

  useEffect(() => {
    if (activeSessionId) sessionStorage.setItem(STORAGE_KEY, activeSessionId);
    else sessionStorage.removeItem(STORAGE_KEY);
  }, [activeSessionId]);

  const loadSessions = useCallback(async (signal?: AbortSignal) => {
    const loaded = await fetchOffroadSessions(signal);
    setSessions(loaded);
    return loaded;
  }, []);

  const loadMessages = useCallback(async (sessionId: string, signal?: AbortSignal) => {
    setIsLoadingMessages(true);
    setError(null);

    try {
      const loaded = await fetchOffroadMessages(sessionId, signal);
      setMessages(loaded.messages);
      setActiveRoute(loaded.route);
    } catch {
      setError('Nie udało się wczytać wiadomości');
      setMessages([]);
      setActiveRoute(null);
    } finally {
      setIsLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        let loaded = await loadSessions(controller.signal);

        if (controller.signal.aborted) return;

        if (loaded.length === 0) {
          const created = await createOffroadSession(controller.signal);
          loaded = [created];
          setSessions(loaded);
        }

        if (controller.signal.aborted) return;

        const stored = sessionStorage.getItem(STORAGE_KEY);
        const resolved =
          stored && loaded.some((s) => s.id === stored)
            ? stored
            : (loaded[0]?.id ?? null);

        setActiveSessionId(resolved);

        if (resolved) await loadMessages(resolved, controller.signal);
        else setActiveRoute(null);
      } catch {
        if (!controller.signal.aborted) setError('Nie udało się wczytać wątków');
      } finally {
        if (!controller.signal.aborted) setIsLoadingSessions(false);
      }
    })();

    return () => controller.abort();
  }, [loadMessages, loadSessions]);

  const selectSession = useCallback(
    async (sessionId: string) => {
      if (sessionId === activeSessionId || isStreaming) return;
      abortRef.current?.abort();
      setActiveSessionId(sessionId);
      await loadMessages(sessionId);
    },
    [activeSessionId, isStreaming, loadMessages],
  );

  const createSession = useCallback(async () => {
    if (isStreaming) return;
    setError(null);

    try {
      const session = await createOffroadSession();
      setSessions((prev) => [session, ...prev]);
      setActiveSessionId(session.id);
      setMessages([]);
      setActiveRoute(null);
    } catch {
      setError('Nie udało się utworzyć wątku');
    }
  }, [isStreaming]);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      if (isStreaming) return;
      setError(null);

      try {
        await deleteOffroadSession(sessionId);
        const remaining = sessions.filter((s) => s.id !== sessionId);
        setSessions(remaining);

        if (activeSessionId !== sessionId) return;

        const next = remaining[0]?.id ?? null;

        if (next) {
          setActiveSessionId(next);
          await loadMessages(next);
          return;
        }

        const created = await createOffroadSession();
        setSessions([created]);
        setActiveSessionId(created.id);
        setMessages([]);
        setActiveRoute(null);
      } catch {
        setError('Nie udało się usunąć wątku');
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
        await streamOffroadMessage({
          sessionId,
          message: options.message,
          retry: options.retry,
          signal: controller.signal,
          onToken: (content) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? { ...m, content: m.content + content, activeTool: null }
                  : m,
              ),
            );
          },
          onToolStart: (name) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? { ...m, activeTool: TOOL_LABELS[name] ?? `Używam ${name}…` }
                  : m,
              ),
            );
          },
          onToolEnd: () => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId ? { ...m, activeTool: null } : m,
              ),
            );
          },
          onRoute: (data) => {
            setActiveRoute(data);
          },
          onDone: () => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMessageId
                  ? { ...m, streaming: false, activeTool: null }
                  : m,
              ),
            );
            void loadSessions().then(setSessions);
          },
          onError: (msg) => {
            setError(msg);
            setMessages((prev) => prev.filter((m) => m.id !== assistantMessageId));
          },
        });
      } catch {
        if (!controller.signal.aborted) {
          setError('Nie udało się wysłać wiadomości');
          setMessages((prev) =>
            prev.filter(
              (m) =>
                m.id !== assistantMessageId &&
                !(options.userMessageId && m.id === options.userMessageId),
            ),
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
      if (!trimmed || !activeSessionId || isStreaming) return;

      const sessionId = activeSessionId;
      const userMessageId = crypto.randomUUID();
      const assistantMessageId = crypto.randomUUID();

      setError(null);
      setIsStreaming(true);
      setMessages((prev) => [
        ...prev,
        { id: userMessageId, role: 'user', content: trimmed, createdAt: new Date().toISOString() },
        {
          id: assistantMessageId,
          role: 'assistant',
          content: '',
          createdAt: new Date().toISOString(),
          streaming: true,
          activeTool: null,
        },
      ]);

      await runStream(sessionId, assistantMessageId, { message: trimmed, userMessageId });
    },
    [activeSessionId, isStreaming, runStream],
  );

  const retryLastMessage = useCallback(async () => {
    if (!activeSessionId || isStreaming) return;
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;

    const sessionId = activeSessionId;
    const assistantMessageId = crypto.randomUUID();

    setError(null);
    setIsStreaming(true);
    setMessages((prev) => {
      const without = [...prev];
      if (without.at(-1)?.role === 'assistant') without.pop();
      return [
        ...without,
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
    setMessages((prev) =>
      prev.map((m) => (m.streaming ? { ...m, streaming: false, activeTool: null } : m)),
    );
  }, []);

  const clearRoute = useCallback(() => {
    const sessionId = activeSessionIdRef.current;
    setActiveRoute(null);

    if (!sessionId) return;

    void clearOffroadSessionRoute(sessionId).catch(() => {
      setError('Nie udało się usunąć trasy');
    });
  }, []);

  return {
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
  };
}
