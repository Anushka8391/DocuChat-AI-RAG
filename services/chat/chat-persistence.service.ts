import { randomUUID } from "node:crypto";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/utils";
import type {
  AgentStructuredResponse,
  AgentToolInvocation,
  ChatConversationSummary,
  ChatMessage,
} from "@/types";

const CONVERSATIONS_TABLE = "chat_conversations";
const MESSAGES_TABLE = "chat_messages";

type ChatConversationRow = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

type ChatMessageRow = {
  id: string;
  role: ChatMessage["role"];
  content: string;
  created_at: string;
};

function buildConversationTitle(message: string) {
  const normalized = message.trim().replace(/\s+/g, " ");
  return normalized.slice(0, 80) || "New chat";
}

export function isMissingChatPersistenceTableError(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;

  // PostgREST "table not found in schema cache" and Postgres "undefined_table".
  return code === "PGRST205" || code === "42P01";
}

/** The conversation exists and belongs to someone else. */
export class ConversationAccessError extends Error {
  constructor() {
    super("Conversation not found.");
    this.name = "ConversationAccessError";
  }
}

const UNIQUE_VIOLATION = "23505";

class ChatPersistenceService {
  async ensureConversation(input: {
    conversationId?: string;
    userId: string;
    title?: string;
  }) {
    const admin = createSupabaseAdminClient();
    const conversationId = input.conversationId ?? randomUUID();

    const findOwner = async () => {
      const { data, error } = await admin
        .from(CONVERSATIONS_TABLE)
        .select("user_id")
        .eq("id", conversationId)
        .maybeSingle<{ user_id: string }>();

      if (error) {
        throw error;
      }

      return data?.user_id ?? null;
    };

    let owner = await findOwner();

    if (!owner) {
      // A plain insert: it can never change the owner of an existing row.
      const { error } = await admin.from(CONVERSATIONS_TABLE).insert({
        id: conversationId,
        user_id: input.userId,
        title: input.title ?? "New chat",
      });

      if (!error) {
        return conversationId;
      }

      if (error.code !== UNIQUE_VIOLATION) {
        throw error;
      }

      owner = await findOwner();
    }

    if (owner !== input.userId) {
      throw new ConversationAccessError();
    }

    return conversationId;
  }

  async storeMessage(input: {
    conversationId: string;
    userId: string;
    message: ChatMessage;
    agent?: AgentStructuredResponse;
    toolInvocations?: AgentToolInvocation[];
  }) {
    const admin = createSupabaseAdminClient();

    const { error } = await admin.from(MESSAGES_TABLE).insert({
      id: input.message.id,
      conversation_id: input.conversationId,
      user_id: input.userId,
      role: input.message.role,
      content: input.message.content,
      created_at: input.message.createdAt,
      agent_response: input.agent ?? null,
      tool_invocations: input.toolInvocations ?? null,
    });

    // A duplicate id means the message is already saved (for example on regenerate).
    if (error && error.code !== UNIQUE_VIOLATION) {
      logError("chatPersistence.storeMessage", error, { conversationId: input.conversationId });
      throw error;
    }

    const { error: updateError } = await admin
      .from(CONVERSATIONS_TABLE)
      .update({ updated_at: new Date().toISOString() })
      .eq("id", input.conversationId)
      .eq("user_id", input.userId);

    if (updateError) {
      logError("chatPersistence.updateConversation", updateError, { conversationId: input.conversationId });
      throw updateError;
    }
  }

  async listConversations(input: { userId: string; limit?: number }): Promise<ChatConversationSummary[]> {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from(CONVERSATIONS_TABLE)
      .select("id, title, created_at, updated_at")
      .eq("user_id", input.userId)
      .order("updated_at", { ascending: false })
      .limit(input.limit ?? 20);

    if (error) {
      throw error;
    }

    return Promise.all(
      ((data ?? []) as ChatConversationRow[]).map(async (conversation) => {
        const { data: latestMessageData } = await admin
          .from(MESSAGES_TABLE)
          .select("content, created_at")
          .eq("conversation_id", conversation.id)
          .eq("user_id", input.userId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle<Pick<ChatMessageRow, "content" | "created_at">>();

        return {
          id: conversation.id,
          title: conversation.title,
          preview: latestMessageData?.content?.slice(0, 100) || conversation.title,
          createdAt: conversation.created_at,
          updatedAt: conversation.updated_at,
        } satisfies ChatConversationSummary;
      }),
    );
  }

  async listMessages(input: { conversationId: string; userId: string }) {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from(MESSAGES_TABLE)
      .select("id, role, content, created_at")
      .eq("conversation_id", input.conversationId)
      .eq("user_id", input.userId)
      .order("created_at", { ascending: true });

    if (error) {
      throw error;
    }

    return (data ?? []).map((row: ChatMessageRow) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      createdAt: row.created_at,
    }));
  }

  createTitleFromMessage(message: string) {
    return buildConversationTitle(message);
  }
}

export const chatPersistenceService = new ChatPersistenceService();
