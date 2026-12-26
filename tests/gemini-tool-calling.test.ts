import { ChatPromptTemplate } from "@langchain/core/prompts";
import { tool } from "@langchain/core/tools";
import { AgentExecutor, createToolCallingAgent } from "langchain/agents";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createChatModel } from "@/lib/gemini/chat-model";
import { extractOutputText } from "@/services/agent/prompt";

// Runs the real LangChain agent and Google SDK against a fake HTTP API.
function sse(parts: unknown[]) {
  const chunk = { candidates: [{ index: 0, content: { role: "model", parts }, finishReason: "STOP" }] };

  return new Response(`data: ${JSON.stringify(chunk)}\r\n\r\n`, {
    headers: { "Content-Type": "text/event-stream" },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("createChatModel tool calling", () => {
  it("returns thought signatures and function response ids to the API", async () => {
    const requests: Array<{ contents: Array<{ role: string; parts: unknown[] }> }> = [];
    const replies = [
      sse([
        { functionCall: { id: "call-1", name: "echo", args: { value: "a" } }, thoughtSignature: "sig-1" },
        { functionCall: { id: "call-2", name: "echo", args: { value: "b" } } },
      ]),
      sse([{ text: "done", thoughtSignature: "sig-2" }]),
    ];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      requests.push(JSON.parse(String(init.body)));
      return replies.shift()!;
    });

    const tools = [
      tool(async (input) => (input as { value: string }).value, {
        name: "echo",
        description: "Echo a value",
        schema: z.object({ value: z.string() }),
      }),
    ];
    const agent = createToolCallingAgent({
      llm: createChatModel({ apiKey: "test-key", model: "gemini-3.5-flash-lite" }) as never,
      tools,
      prompt: ChatPromptTemplate.fromMessages([
        ["system", "test"],
        ["human", "{input}"],
        ["placeholder", "{agent_scratchpad}"],
      ]),
    });

    const result = await new AgentExecutor({ agent, tools }).invoke({ input: "go" });

    expect(extractOutputText(result.output)).toBe("done");
    expect(requests).toHaveLength(2);

    const [, modelTurn, toolTurn] = requests[1].contents;
    expect(modelTurn.parts).toEqual([
      { functionCall: { id: "call-1", name: "echo", args: { value: "a" } }, thoughtSignature: "sig-1" },
      { functionCall: { id: "call-2", name: "echo", args: { value: "b" } } },
    ]);
    expect(toolTurn.role).toBe("user");
    expect(toolTurn.parts).toMatchObject([
      { functionResponse: { id: "call-1", name: "echo" } },
      { functionResponse: { id: "call-2", name: "echo" } },
    ]);
  });
});
