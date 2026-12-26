// Chat models the server is willing to call. All are stable Gemini 3.x models.
export const ALLOWED_CHAT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
] as const;

export type ChatModelName = (typeof ALLOWED_CHAT_MODELS)[number];

export const DEFAULT_CHAT_MODEL: ChatModelName = "gemini-3.5-flash-lite";

export function isAllowedChatModel(value: unknown): value is ChatModelName {
  return (ALLOWED_CHAT_MODELS as readonly unknown[]).includes(value);
}

/** Picks the first allowlisted candidate: the client's choice, then the configured one. */
export function resolveChatModel(requested?: string, configured?: string): ChatModelName {
  if (isAllowedChatModel(requested)) {
    return requested;
  }

  return isAllowedChatModel(configured) ? configured : DEFAULT_CHAT_MODEL;
}
