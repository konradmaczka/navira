export type TripContext = {
  startLocation?: string;
  startDate?: string;
  endDate?: string;
  locale?: string;
  shownTripDestinations?: string[];
  lastTripSearchKey?: string;
};

export type ChatStreamBody = {
  message?: string;
  context?: TripContext;
  retry?: boolean;
};

export type ChatSessionDto = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type ChatMessageDto = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
};
