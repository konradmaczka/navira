export function extractTokenContent(chunk: unknown): string {
  if (!chunk || typeof chunk !== 'object') {
    return '';
  }

  const content = (chunk as { content?: unknown }).content;

  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }

        if (part && typeof part === 'object' && 'text' in part) {
          const text = (part as { text?: unknown }).text;
          return typeof text === 'string' ? text : '';
        }

        return '';
      })
      .join('');
  }

  return '';
}

function getEventDataField(data: unknown, field: 'input' | 'output'): unknown {
  if (!data || typeof data !== 'object') {
    return undefined;
  }

  return (data as Record<string, unknown>)[field];
}

export function extractStreamEventName(name: unknown): string {
  return typeof name === 'string' ? name : '';
}

export function extractToolInput(data: unknown): unknown {
  const input = getEventDataField(data, 'input');
  return unwrapToolPayload(input);
}

export function extractToolOutput(data: unknown): unknown {
  const output = getEventDataField(data, 'output');
  return unwrapToolPayload(output);
}

function unwrapToolPayload(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;

    if ('content' in record && typeof record.content === 'string') {
      return record.content;
    }

    if ('input' in record) {
      return unwrapToolPayload(record.input);
    }
  }

  return value;
}

export function serializeToolOutput(output: unknown): string {
  const unwrapped = unwrapToolPayload(output);

  if (typeof unwrapped === 'string') {
    return unwrapped;
  }

  return JSON.stringify(unwrapped ?? '');
}

export function extractAgentNs(metadata: unknown): string | undefined {
  if (!metadata || typeof metadata !== 'object') {
    return undefined;
  }

  const record = metadata as Record<string, unknown>;
  const checkpointNs = record.checkpoint_ns ?? record.langgraph_checkpoint_ns;

  return typeof checkpointNs === 'string' ? checkpointNs : undefined;
}

export function isSupervisorModelStream(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== 'object') {
    return false;
  }

  const record = metadata as Record<string, unknown>;
  const checkpointNs = record.checkpoint_ns ?? record.langgraph_checkpoint_ns;

  return (
    typeof checkpointNs === 'string' && checkpointNs.startsWith('supervisor:')
  );
}

export function writeSseEvent(
  res: { write: (chunk: string) => void },
  event: string,
  data: unknown,
): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
