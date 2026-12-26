"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  loadStoredConversations,
  persistStoredConversations,
  sanitizeStoredConversations,
  type StoredConversation,
} from "@/lib/chat-storage";
import { logError } from "@/lib/utils";
import type { ChatConversationSummary, ChatMessage, UploadedFileMetadata } from "@/types";


interface SendMessageOptions {
  attachedFile?: UploadedFileMetadata | null;
  attachedFiles?: UploadedFileMetadata[] | null;
}

function toSummary(conversation: StoredConversation): ChatConversationSummary {
  return {
    id: conversation.id,
    title: conversation.title,
    preview: conversation.preview,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  };
}

function getConversationTitle(value: string) {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized ? normalized.slice(0, 42) : "New chat";
}

function getPreview(messages: ChatMessage[]) {
  const lastMessage = [...messages]
    .reverse()
    .find((message) => message.content.trim().length > 0);

  if (!lastMessage) {
    return "Start a new conversation";
  }

  return lastMessage.content.replace(/\s+/g, " ").trim().slice(0, 88);
}

export function useChat(userId: string, initialMessages: ChatMessage[] = []) {
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [conversations, setConversations] = useState<ChatConversationSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const storeRef = useRef<StoredConversation[]>([]);
  const hasHydratedRef = useRef(false);

  const syncStore = useCallback(
    (nextStore: StoredConversation[], activeId?: string) => {
      const sanitizedStore = sanitizeStoredConversations(nextStore);

      storeRef.current = sanitizedStore;
      setConversations(sanitizedStore.map(toSummary));

      if (hasHydratedRef.current) {
        persistStoredConversations(userId, sanitizedStore);
      }

      if (typeof activeId !== "undefined") {
        setConversationId(activeId);
        const activeConversation = sanitizedStore.find((item) => item.id === activeId);
        setMessages(activeConversation?.messages ?? initialMessages);
      }
    },
    [initialMessages, userId],
  );

  const upsertConversation = useCallback(
    (conversation: StoredConversation) => {
      const remaining = storeRef.current.filter((item) => item.id !== conversation.id);
      const nextStore = [conversation, ...remaining].sort(
        (left, right) =>
          new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime(),
      );

      syncStore(nextStore, conversation.id);
      return conversation;
    },
    [syncStore],
  );

  useEffect(() => {
    const loaded = loadStoredConversations(userId);
    hasHydratedRef.current = true;
    storeRef.current = loaded;
    // localStorage is only readable after mount, so this cannot run during render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConversations(loaded.map(toSummary));
    setConversationId(undefined);
    setMessages(initialMessages);
  }, [initialMessages, userId]);

  const refreshConversations = useCallback(async () => {
    const loaded = loadStoredConversations(userId);
    syncStore(loaded, conversationId);
    return loaded.map(toSummary);
  }, [conversationId, syncStore, userId]);

  const loadConversation = useCallback(
    (nextConversationId: string) => {
      const activeConversation = storeRef.current.find((item) => item.id === nextConversationId);

      if (!activeConversation) {
        return;
      }

      setConversationId(nextConversationId);
      setMessages(activeConversation.messages.length > 0 ? activeConversation.messages : initialMessages);
    },
    [initialMessages],
  );

  const startNewChat = useCallback(() => {
    const sanitizedStore = sanitizeStoredConversations(storeRef.current);

    storeRef.current = sanitizedStore;
    setConversations(sanitizedStore.map(toSummary));

    if (hasHydratedRef.current) {
      persistStoredConversations(userId, sanitizedStore);
    }

    setConversationId(undefined);
    setMessages(initialMessages);
  }, [initialMessages, userId]);

  const renameConversation = useCallback(
    (targetId: string, title: string) => {
      const trimmedTitle = title.trim();

      if (!trimmedTitle) {
        return;
      }

      const nextStore = storeRef.current.map((item) =>
        item.id === targetId ? { ...item, title: trimmedTitle, updatedAt: new Date().toISOString() } : item,
      );

      syncStore(nextStore, conversationId);
    },
    [conversationId, syncStore],
  );

  const deleteConversation = useCallback(
    (targetId: string) => {
      const nextStore = storeRef.current.filter((item) => item.id !== targetId);

      if (nextStore.length === 0) {
        syncStore([], undefined);
        setConversationId(undefined);
        setMessages(initialMessages);
        return;
      }

      const nextActiveId = conversationId === targetId ? nextStore[0].id : conversationId;
      syncStore(nextStore, nextActiveId);
    },
    [conversationId, initialMessages, syncStore],
  );

  const streamAssistantResponse = useCallback(
    async (
      _prompt: string,
      nextMessages: ChatMessage[],
      conversation: StoredConversation,
      attachedFile?: UploadedFileMetadata | null,
      attachedFiles?: UploadedFileMetadata[] | null,
    ) => {
      const assistantId = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      setMessages([
        ...nextMessages,
        {
          id: assistantId,
          role: "assistant",
          content: "",
          createdAt,
        },
      ]);

      let streamedContent = "";
      let finalMetadata: Pick<ChatMessage, "sources" | "usedTools" | "steps" | "attachments"> = {};

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: nextMessages,
            conversationId: conversation.id,
            attachedFile: attachedFile ?? null,
            attachedFiles: attachedFiles ?? null,
          }),
        });

        if (!res.ok || !res.body) {
          throw new Error(`API error: ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const part of parts) {
            const eventMatch = part.match(/^event: (\w+)\ndata: ([\s\S]+)$/);
            if (!eventMatch) continue;

            const [, eventType, rawData] = eventMatch;
            let payload: Record<string, unknown>;

            try {
              payload = JSON.parse(rawData) as Record<string, unknown>;
            } catch (parseError) {
              logError("useChat.streamAssistantResponse.parseSse", parseError);
              continue;
            }

            if (eventType === "chunk") {
              streamedContent += String(payload.content ?? "");
              setMessages((current) =>
                current.map((message) =>
                  message.id === assistantId
                    ? { ...message, content: streamedContent }
                    : message,
                ),
              );
            } else if (eventType === "done") {
              const agent = payload.agent as Record<string, unknown> | undefined;
              finalMetadata = {
                sources: Array.isArray(agent?.sources)
                  ? (agent.sources as string[])
                  : undefined,
                usedTools: Array.isArray(agent?.usedTools)
                  ? (agent.usedTools as string[])
                  : undefined,
                attachments: Array.isArray(agent?.attachments)
                  ? (agent.attachments as UploadedFileMetadata[])
                  : attachedFiles?.length
                    ? attachedFiles
                    : attachedFile
                      ? [attachedFile]
                      : undefined,
              };
              const reply = payload.reply as Record<string, unknown> | undefined;
              if (typeof reply?.content === "string") {
                streamedContent = reply.content;
              }
              const replyAttachments = Array.isArray(reply?.attachments)
                ? (reply.attachments as UploadedFileMetadata[])
                : undefined;
              if (replyAttachments?.length) {
                finalMetadata = {
                  ...finalMetadata,
                  attachments: replyAttachments,
                };
              }
              setMessages((current) =>
                current.map((message) =>
                  message.id === assistantId
                    ? { ...message, content: streamedContent, ...finalMetadata }
                    : message,
                ),
              );
            } else if (eventType === "error") {
              streamedContent = String(payload.details ?? payload.error ?? "Something went wrong.");
              setMessages((current) =>
                current.map((message) =>
                  message.id === assistantId
                    ? { ...message, content: streamedContent }
                    : message,
                ),
              );
            }
          }
        }
      } catch (err) {
        const errorText = err instanceof Error ? err.message : "Request failed.";
        logError("useChat.streamAssistantResponse", err, { conversationId: conversation.id });
        streamedContent = errorText;
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId ? { ...message, content: errorText } : message,
          ),
        );
      }

      const finalAssistantMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: streamedContent,
        createdAt,
        ...finalMetadata,
      };

      upsertConversation({
        ...conversation,
        preview: getPreview([...nextMessages, finalAssistantMessage]),
        updatedAt: createdAt,
        messages: [...nextMessages, finalAssistantMessage],
      });
    },
    [upsertConversation],
  );

  const sendMessage = useCallback(
    async (content: string, options: SendMessageOptions = {}) => {
      if (!content.trim() || isLoading) {
        return;
      }

      setIsLoading(true);

      try {
        const createdAt = new Date().toISOString();
        const activeConversation = storeRef.current.find((item) => item.id === conversationId) ?? {
          id: crypto.randomUUID(),
          title: getConversationTitle(content),
          preview: "Start a new conversation",
          createdAt,
          updatedAt: createdAt,
          messages: [],
        };

        const userMessage: ChatMessage = {
          id: crypto.randomUUID(),
          role: "user",
          content,
          createdAt,
          attachments: options.attachedFile ? [options.attachedFile] : undefined,
        };

        const nextMessages = [...activeConversation.messages, userMessage];
        const titledConversation = {
          ...activeConversation,
          title:
            activeConversation.title === "New chat"
              ? getConversationTitle(content)
              : activeConversation.title,
          preview: getPreview(nextMessages),
          updatedAt: createdAt,
          messages: nextMessages,
        };

        upsertConversation(titledConversation);
        await streamAssistantResponse(
          content,
          nextMessages,
          titledConversation,
          options.attachedFile ?? null,
          options.attachedFiles ?? null,
        );
      } finally {
        setIsLoading(false);
      }
    },
    [conversationId, isLoading, streamAssistantResponse, upsertConversation],
  );

  const regenerateLastResponse = useCallback(async () => {
    if (isLoading) {
      return;
    }

    const activeConversation = storeRef.current.find((item) => item.id === conversationId);

    if (!activeConversation) {
      return;
    }

    const lastUserMessage = [...activeConversation.messages]
      .reverse()
      .find((message) => message.role === "user");

    if (!lastUserMessage) {
      return;
    }

    const nextMessages = [...activeConversation.messages];

    if (nextMessages.at(-1)?.role === "assistant") {
      nextMessages.pop();
    }

    const updatedConversation = {
      ...activeConversation,
      preview: getPreview(nextMessages),
      updatedAt: new Date().toISOString(),
      messages: nextMessages,
    };

    upsertConversation(updatedConversation);
    setIsLoading(true);

    try {
      await streamAssistantResponse(lastUserMessage.content, nextMessages, updatedConversation);
    } finally {
      setIsLoading(false);
    }
  }, [conversationId, isLoading, streamAssistantResponse, upsertConversation]);

  return {
    conversationId,
    conversations,
    isLoading,
    messages,
    loadConversation,
    refreshConversations,
    sendMessage,
    setMessages,
    startNewChat,
    renameConversation,
    deleteConversation,
    regenerateLastResponse,
  };
}
