export function parsePlannerDate(date: string): Date | null {
  const isoMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (isoMatch) {
    return new Date(+isoMatch[1], +isoMatch[2] - 1, +isoMatch[3]);
  }

  const dmyMatch = date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);

  if (dmyMatch) {
    return new Date(+dmyMatch[3], +dmyMatch[2] - 1, +dmyMatch[1]);
  }

  return null;
}

export function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function formatDisplayDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');

  return `${day}.${month}.${year}`;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);

  return next;
}

export function expandOutboundDates(
  preferredDate: string,
  flexDays: number,
): string[] {
  const base = parsePlannerDate(preferredDate);

  if (!base) {
    return [preferredDate];
  }

  const dates: string[] = [];

  for (let offset = -flexDays; offset <= flexDays; offset += 1) {
    dates.push(formatIsoDate(addDays(base, offset)));
  }

  return [...new Set(dates)];
}

export function expandReturnDates(
  preferredDate: string,
  flexDays: number,
): string[] {
  const base = parsePlannerDate(preferredDate);

  if (!base) {
    return [preferredDate];
  }

  const dates: string[] = [];

  for (let offset = -flexDays; offset <= 0; offset += 1) {
    dates.push(formatIsoDate(addDays(base, offset)));
  }

  return [...new Set(dates)];
}

export function isDateBefore(left: string, right: string): boolean {
  return left < right;
}

export function getPreviousDayDate(preferredDate: string): string | null {
  const base = parsePlannerDate(preferredDate);

  if (!base) {
    return null;
  }

  return formatIsoDate(addDays(base, -1));
}
