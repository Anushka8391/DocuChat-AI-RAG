import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  chatPersistenceService,
  ConversationAccessError,
} from "@/services/chat/chat-persistence.service";

const maybeSingle = vi.fn();
const insert = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }), insert }),
  }),
}));

const input = { conversationId: "11111111-1111-4111-8111-111111111111", userId: "me" };

beforeEach(() => {
  maybeSingle.mockReset();
  insert.mockReset();
});

describe("ensureConversation", () => {
  it("rejects another user's conversation without writing", async () => {
    maybeSingle.mockResolvedValue({ data: { user_id: "someone-else" }, error: null });

    await expect(chatPersistenceService.ensureConversation(input)).rejects.toBeInstanceOf(
      ConversationAccessError,
    );
    expect(insert).not.toHaveBeenCalled();
  });

  it("leaves the user's own conversation unchanged", async () => {
    maybeSingle.mockResolvedValue({ data: { user_id: "me" }, error: null });

    await expect(chatPersistenceService.ensureConversation(input)).resolves.toBe(input.conversationId);
    expect(insert).not.toHaveBeenCalled();
  });

  it("creates a new conversation", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    insert.mockResolvedValue({ error: null });

    await chatPersistenceService.ensureConversation(input);

    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "me" }));
  });

  it("rejects when another user creates the id first", async () => {
    maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { user_id: "someone-else" }, error: null });
    insert.mockResolvedValue({ error: { code: "23505" } });

    await expect(chatPersistenceService.ensureConversation(input)).rejects.toBeInstanceOf(
      ConversationAccessError,
    );
  });
});
