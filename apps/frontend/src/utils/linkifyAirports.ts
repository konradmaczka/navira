import type { FlightDestinationLabel } from '../api/flights';

const DIRECTION_HEADERS = new Set([
  'kierunek',
  'direction',
  'destination',
  'cel',
]);

function linkifyIataCodes(content: string): string {
  return content.replace(/\(([A-Z]{3})\)/g, '[$1](airport:$1)');
}

function extractOriginIata(content: string): string | null {
  const match = content.match(/\(([A-Z]{3})\)/);

  return match?.[1] ?? null;
}

function linkifyTableDestinations(
  content: string,
  destinations: FlightDestinationLabel[],
  originIata: string | null,
): string {
  const byDestination = new Map(
    destinations.map((entry) => [
      entry.destination.trim().toUpperCase(),
      entry.destinationIata,
    ]),
  );

  let directionColumnIndex: number | null = null;

  return content
    .split('\n')
    .map((line) => {
      if (!line.startsWith('|') || line.includes(':---')) {
        return line;
      }

      const parts = line.split('|');
      const cells = parts.slice(1, -1).map((cell) => cell.trim());

      if (directionColumnIndex === null) {
        const headerIndex = cells.findIndex((cell) =>
          DIRECTION_HEADERS.has(cell.toLowerCase()),
        );

        if (headerIndex !== -1) {
          directionColumnIndex = headerIndex;
          return line;
        }
      }

      if (directionColumnIndex === null) {
        return line;
      }

      const destinationCell = cells[directionColumnIndex];

      if (!destinationCell || destinationCell.includes('](')) {
        return line;
      }

      const iata = byDestination.get(destinationCell.toUpperCase());

      if (!iata) {
        return line;
      }

      const href = originIata
        ? `route:${originIata}:${iata}`
        : `airport:${iata}`;

      cells[directionColumnIndex] = `[${destinationCell}](${href})`;

      return `| ${cells.join(' | ')} |`;
    })
    .join('\n');
}

export function linkifyAirports(
  content: string,
  destinations: FlightDestinationLabel[] = [],
): string {
  const withIataCodes = linkifyIataCodes(content);

  if (destinations.length === 0) {
    return withIataCodes;
  }

  return linkifyTableDestinations(
    withIataCodes,
    destinations,
    extractOriginIata(content),
  );
}
