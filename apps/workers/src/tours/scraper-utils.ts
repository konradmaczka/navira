export const REQUEST_HEADERS = {
  Accept:
    'text/html,application/json;q=0.9,application/xhtml+xml;q=0.8,*/*;q=0.7',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
};

export function hashToSourceId(value: string): string {
  let hash = 0;

  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }

  return String(Math.abs(hash) || 1);
}

export async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, { headers: REQUEST_HEADERS });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }

  return response.text();
}

export function parsePolishPrice(
  value: string | number | null | undefined,
): number | null {
  if (value == null) {
    return null;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  const normalized = value.replace(/\s/g, '').replace(',', '.');
  const match = normalized.match(/(\d+(?:\.\d+)?)/);

  if (!match) {
    return null;
  }

  const parsed = Number.parseFloat(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parsePolishDate(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }

  const dotted = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);

  if (dotted) {
    const [, dd, mm, yyyy] = dotted;
    return new Date(`${yyyy}-${mm}-${dd}T12:00:00`);
  }

  const isoDate = value.match(/^(\d{4}-\d{2}-\d{2})/);

  if (isoDate) {
    return new Date(`${isoDate[1]}T12:00:00`);
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function decodeNextData(html: string): unknown {
  const match = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s,
  );

  if (!match) {
    throw new Error('Missing __NEXT_DATA__ payload');
  }

  const raw = match[1].trim();

  try {
    return JSON.parse(raw);
  } catch {
    return JSON.parse(Buffer.from(raw, 'base64').toString('utf-8'));
  }
}

export function absoluteUrl(base: string, path: string): string {
  return new URL(path, base).toString();
}
