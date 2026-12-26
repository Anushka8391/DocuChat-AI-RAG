import { ChatPromptTemplate } from "@langchain/core/prompts";
import { describe, expect, it } from "vitest";

import { DEFAULT_CHAT_MODEL, resolveChatModel } from "@/lib/models";
import { getSafeRedirectUrl } from "@/lib/safe-redirect";
import { isChatRequestBody } from "@/lib/validators/chat";
import { buildSystemPrompt } from "@/services/agent/prompt";

const origin = "https://app.example";

describe("getSafeRedirectUrl", () => {
  it.each(["//evil.example", "/\\evil.example", "/\t/evil.example", "https://evil.example", "evil", null])(
    "falls back to /chat for %j",
    (next) => {
      expect(getSafeRedirectUrl(next, origin).href).toBe(`${origin}/chat`);
    },
  );

  it("keeps a same-origin path and query", () => {
    expect(getSafeRedirectUrl("/chat?a=1", origin).href).toBe(`${origin}/chat?a=1`);
  });

  it("stays on the origin for dot segments that leave a double slash", () => {
    expect(getSafeRedirectUrl("/.//evil.example", origin).origin).toBe(origin);
  });
});

describe("system prompt", () => {
  it("treats braces in custom instructions as literal text", async () => {
    const custom = 'Reply as {"a": {b}} or {input}';
    const prompt = ChatPromptTemplate.fromMessages([["system", buildSystemPrompt(custom)]]);

    const [message] = await prompt.formatMessages({});

    expect(message.content).toContain(custom);
  });
});

describe("model allowlist", () => {
  const body = { message: "hi", messages: [] };

  it("rejects unknown client models and malformed conversation ids", () => {
    expect(isChatRequestBody(body)).toBe(true);
    expect(isChatRequestBody({ ...body, model: "gemini-4-neon" })).toBe(false);
    expect(isChatRequestBody({ ...body, conversationId: "starter-ui-refresh" })).toBe(false);
  });

  it("falls back to the default for anything not allowlisted", () => {
    expect(resolveChatModel("gpt-4o", "gemini-2.5-flash")).toBe(DEFAULT_CHAT_MODEL);
    expect(resolveChatModel(undefined, "gemini-3.6-flash")).toBe("gemini-3.6-flash");
  });
});
