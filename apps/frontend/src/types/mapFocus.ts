export type AirportMapFocus =
  | { kind: 'single'; iata: string }
  | { kind: 'route'; fromIata: string; toIata: string };
