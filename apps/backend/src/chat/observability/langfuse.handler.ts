import { CallbackHandler } from '@langfuse/langchain';
import type { TripContext } from '../chat.types';

export function createLangfuseHandlers(
  sessionId: string,
  context?: TripContext,
): CallbackHandler[] {
  if (!process.env.LANGFUSE_SECRET_KEY || !process.env.LANGFUSE_PUBLIC_KEY) {
    return [];
  }

  return [
    new CallbackHandler({
      sessionId,
      traceMetadata: context ? { tripContext: context } : undefined,
    }),
  ];
}
