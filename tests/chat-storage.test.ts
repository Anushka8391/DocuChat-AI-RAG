import { afterEach, describe, expect, it, vi } from "vitest";

import { loadStoredConversations, persistStoredConversations } from "@/lib/chat-storage";

const conversation = {
  id: "1",
  title: "t",
  preview: "p",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  messages: [{ id: "m", role: "user" as const, content: "secret", createdAt: "2026-01-01T00:00:00Z" }],
};

function stubStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    },
  });
  return data;
}

afterEach(() => vi.unstubAllGlobals());

describe("chat storage", () => {
  it("starts empty and removes the old shared key", () => {
    const data = stubStorage({ "agentic-rag-chat-store-v3": JSON.stringify([conversation]) });

    expect(loadStoredConversations("user-a")).toEqual([]);
    expect(data.size).toBe(0);
  });

  it("keeps each user's chats separate", () => {
    stubStorage();
    persistStoredConversations("user-a", [conversation]);

    expect(loadStoredConversations("user-a")).toHaveLength(1);
    expect(loadStoredConversations("user-b")).toEqual([]);
  });
});
