import { logError } from "@/lib/utils";
import type { ChatConversationSummary, ChatMessage } from "@/types";

// The v3 key was shared by every account in a browser, so it is deleted, not migrated.
const LEGACY_STORAGE_KEY = "agentic-rag-chat-store-v3";

export interface StoredConversation extends ChatConversationSummary {
  messages: ChatMessage[];
}

export function getChatStorageKey(userId: string) {
  return `agentic-rag-chat-store-v4:${userId}`;
}

export function sanitizeStoredConversations(conversations: StoredConversation[]) {
  return conversations.filter((conversation) =>
    conversation.messages.some((message) => message.content.trim().length > 0),
  );
}

export function loadStoredConversations(userId: string): StoredConversation[] {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(getChatStorageKey(userId)) ?? "[]",
    );

    return Array.isArray(parsed) ? sanitizeStoredConversations(parsed as StoredConversation[]) : [];
  } catch (error) {
    logError("chatStorage.load", error);
    return [];
  }
}

export function persistStoredConversations(userId: string, conversations: StoredConversation[]) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(
      getChatStorageKey(userId),
      JSON.stringify(sanitizeStoredConversations(conversations)),
    );
  } catch (error) {
    logError("chatStorage.persist", error);
  }
}
