export type ChatSession = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
};

export type TripContext = {
  startLocation?: string;
  startDate?: string;
  endDate?: string;
  locale?: string;
};

export async function fetchChatSessions(
  signal?: AbortSignal,
): Promise<ChatSession[]> {
  const response = await fetch('/api/chat/sessions', { signal });

  if (!response.ok) {
    throw new Error('Failed to fetch chat sessions');
  }

  return response.json();
}

export async function createChatSession(
  signal?: AbortSignal,
): Promise<ChatSession> {
  const response = await fetch('/api/chat/sessions', {
    method: 'POST',
    signal,
  });

  if (!response.ok) {
    throw new Error('Failed to create chat session');
  }

  return response.json();
}

export async function deleteChatSession(
  sessionId: string,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`/api/chat/sessions/${sessionId}`, {
    method: 'DELETE',
    signal,
  });

  if (!response.ok) {
    throw new Error('Failed to delete chat session');
  }
}

export async function fetchChatMessages(
  sessionId: string,
  signal?: AbortSignal,
): Promise<ChatMessage[]> {
  const response = await fetch(`/api/chat/sessions/${sessionId}/messages`, {
    signal,
  });

  if (!response.ok) {
    throw new Error('Failed to fetch chat messages');
  }

  return response.json();
}

type StreamChatMessageOptions = {
  sessionId: string;
  message?: string;
  retry?: boolean;
  context?: TripContext;
  signal?: AbortSignal;
  onToken: (content: string) => void;
  onToolStart: (name: string) => void;
  onToolEnd: () => void;
  onDone: () => void;
  onError: (message: string) => void;
};

export async function streamChatMessage(
  options: StreamChatMessageOptions,
): Promise<void> {
  const { sessionId, message, retry, context, signal, onToken, onToolStart, onToolEnd, onDone, onError } =
    options;

  const response = await fetch(`/api/chat/sessions/${sessionId}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ message, retry, context }),
    signal,
  });

  if (!response.ok) {
    onError('Failed to send message');
    return;
  }

  const reader = response.body?.getReader();

  if (!reader) {
    onError('No response body');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';

    for (const part of parts) {
      if (!part.trim()) {
        continue;
      }

      let eventType = 'message';
      let data = '';

      for (const line of part.split('\n')) {
        if (line.startsWith('event: ')) {
          eventType = line.slice(7);
        } else if (line.startsWith('data: ')) {
          data = line.slice(6);
        }
      }

      if (!data) {
        continue;
      }

      const parsed = JSON.parse(data) as {
        content?: string;
        message?: string;
        name?: string;
      };

      if (eventType === 'token' && parsed.content) {
        onToken(parsed.content);
      } else if (eventType === 'tool_start' && parsed.name) {
        onToolStart(parsed.name);
      } else if (eventType === 'tool_end') {
        onToolEnd();
      } else if (eventType === 'done') {
        onDone();
      } else if (eventType === 'error') {
        onError(parsed.message ?? 'Unknown error');
      }
    }
  }
}
