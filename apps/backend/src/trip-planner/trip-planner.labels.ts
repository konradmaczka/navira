export type TripFormatterLabels = {
  outbound: string;
  return: string;
  layover: (minutes: number) => string;
  tripDates: (outboundDate: string, returnDate: string) => string;
  intro: (params: {
    origin: string;
    tripStart: string;
    tripEnd: string;
    budgetFormatted: string;
  }) => string;
  relaxedDatesNote: (flexDays: number) => string;
};

const LABELS: Record<string, TripFormatterLabels> = {
  en: {
    outbound: 'Outbound:',
    return: 'Return:',
    layover: (minutes) => `[layover ${minutes} min]`,
    tripDates: (outboundDate, returnDate) =>
      `(outbound ${outboundDate}, return ${returnDate})`,
    intro: ({ origin, tripStart, tripEnd, budgetFormatted }) =>
      `Trip options from ${origin} (${tripStart} – ${tripEnd}, flexible flight dates) within ${budgetFormatted}:`,
    relaxedDatesNote: (flexDays) =>
      `(extended date flexibility ±${flexDays} days to find more options)`,
  },
  pl: {
    outbound: 'Wylot:',
    return: 'Powrót:',
    layover: (minutes) => `[przesiadka ${minutes} min]`,
    tripDates: (outboundDate, returnDate) =>
      `(wylot ${outboundDate}, powrót ${returnDate})`,
    intro: ({ origin, tripStart, tripEnd, budgetFormatted }) =>
      `Oto propozycje wyjazdu z ${origin} (${tripStart} – ${tripEnd}, z lekką elastycznością dat lotów) w budżecie do ${budgetFormatted}:`,
    relaxedDatesNote: (flexDays) =>
      `(poszerzone okno dat ±${flexDays} dni, żeby znaleźć więcej opcji)`,
  },
};

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  pl: 'Polish',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
};

export function resolveLocale(locale?: string): string {
  if (!locale) {
    return 'en';
  }

  return locale.split('-')[0]?.toLowerCase() || 'en';
}

export function getTripFormatterLabels(locale?: string): TripFormatterLabels {
  const lang = resolveLocale(locale);

  return LABELS[lang] ?? LABELS.en;
}

export function getLanguageName(locale?: string): string {
  const lang = resolveLocale(locale);

  return LANGUAGE_NAMES[lang] ?? LANGUAGE_NAMES.en;
}

export function formatLocalizedPrice(
  price: number,
  currency: string,
  locale?: string,
): string {
  try {
    return new Intl.NumberFormat(resolveLocale(locale), {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(price);
  } catch {
    return `${price.toFixed(2)} ${currency}`;
  }
}
