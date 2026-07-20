import type {
  TripPlannerItinerary,
  TripPlannerLeg,
  TripPlannerOption,
} from './trip-planner.types';
import { formatDisplayDate } from './trip-planner.dates';
import {
  formatLocalizedPrice,
  getTripFormatterLabels,
  type TripFormatterLabels,
} from './trip-planner.labels';

function formatLeg(leg: TripPlannerLeg, labels: TripFormatterLabels): string {
  const price =
    leg.price != null && leg.currency ? `, ${leg.price} ${leg.currency}` : '';
  const layover =
    leg.layoverMinutes != null ? ` ${labels.layover(leg.layoverMinutes)}` : '';

  return `- ${leg.scheduledDate} ${leg.originIata} ${leg.scheduledTime} → ${leg.destinationIata} ${leg.arrivalTime} (${leg.flightNo}${price})${layover}`;
}

function formatItinerary(
  label: string,
  itinerary: TripPlannerItinerary,
  labels: TripFormatterLabels,
): string {
  const lines = itinerary.legs.map((leg) => formatLeg(leg, labels));

  return `${label}\n${lines.join('\n')}`;
}

export function formatTripOptionsSummary(
  options: TripPlannerOption[],
  cityNames: Record<string, string> = {},
  descriptions: Record<string, string> = {},
  locale?: string,
): string {
  const labels = getTripFormatterLabels(locale);

  return options
    .map((option) => {
      const city = cityNames[option.destinationIata] ?? option.destinationIata;
      const header = `**${city} (${option.destinationIata}) — ${formatLocalizedPrice(option.totalPrice, option.budgetCurrency, locale)}** ${labels.tripDates(formatDisplayDate(option.outboundDate), formatDisplayDate(option.returnDate))}`;
      const description = descriptions[option.destinationIata];
      const outbound = formatItinerary(
        labels.outbound,
        option.outbound,
        labels,
      );
      const returnTrip = formatItinerary(labels.return, option.return, labels);
      const parts = [header];

      if (description) {
        parts.push(description);
      }

      parts.push(outbound, returnTrip);

      return parts.join('\n\n');
    })
    .join('\n\n');
}
