import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

// Gemini 3 rejects a tool-calling turn unless each `functionCall` comes back with its
// `thoughtSignature`, and each `functionResponse` carries the matching id. The installed
// @langchain/google-genai (0.2.x) drops both, so this remembers the parts the API sent
// and restores them on the next request. Remove after upgrading to a version that does it.

type FunctionCall = { id?: string; name: string; args?: unknown };
type Part = {
  text?: string;
  thoughtSignature?: string;
  functionCall?: FunctionCall;
  functionResponse?: { id?: string; name: string; response: unknown };
};
type Content = { role?: string; parts: Part[] };
type GenerateRequest = { contents: Content[] };
type GenerateResponse = { candidates?: Array<{ content?: Content }> };

type GenerativeClient = {
  generateContent: (
    request: GenerateRequest,
    ...rest: unknown[]
  ) => Promise<{ response: GenerateResponse }>;
  generateContentStream: (
    request: GenerateRequest,
    ...rest: unknown[]
  ) => Promise<{ stream: AsyncIterable<GenerateResponse> }>;
};

// Documented value for history that has no signature of its own.
const SKIP_SIGNATURE = "skip_thought_signature_validator";

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }

  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(",")}}`;
  }

  return JSON.stringify(value) ?? "null";
}

function callKey(call: FunctionCall) {
  return `${call.name}:${stableStringify(call.args ?? {})}`;
}

export function createSignatureStore() {
  const seen = new Map<string, Part[]>();

  return {
    record(response: GenerateResponse) {
      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.functionCall) {
          const key = callKey(part.functionCall);
          seen.set(key, [...(seen.get(key) ?? []), part]);
        }
      }
    },

    restore(request: GenerateRequest): GenerateRequest {
      const used = new Map<string, number>();
      let pendingIds: Array<string | undefined> = [];
      const contents: Content[] = [];

      for (const content of request.contents) {
        if (content.role === "model") {
          let callIndex = 0;
          pendingIds = [];

          contents.push({
            ...content,
            parts: content.parts.map((part) => {
              if (!part.functionCall) {
                return part;
              }

              const key = callKey(part.functionCall);
              const occurrence = used.get(key) ?? 0;
              used.set(key, occurrence + 1);
              const original = seen.get(key)?.[occurrence];
              const isFirstCall = callIndex++ === 0;
              pendingIds.push(original?.functionCall?.id);

              if (original) {
                return original;
              }

              return isFirstCall ? { ...part, thoughtSignature: SKIP_SIGNATURE } : part;
            }),
          });
          continue;
        }

        if (content.parts.some((part) => part.functionResponse)) {
          const parts = content.parts.map((part) => {
            if (!part.functionResponse) {
              return part;
            }

            const id = pendingIds.shift();
            return id ? { functionResponse: { ...part.functionResponse, id } } : part;
          });
          const previous = contents.at(-1);

          // Parallel results belong in a single user turn.
          if (previous?.role === "user" && previous.parts.every((part) => part.functionResponse)) {
            previous.parts.push(...parts);
          } else {
            contents.push({ role: "user", parts });
          }
          continue;
        }

        contents.push(content);
      }

      return { ...request, contents };
    },
  };
}

export function createChatModel(input: { apiKey: string; model: string }) {
  // No temperature/topP: Gemini 3.x deprecates the sampling parameters.
  const chatModel = new ChatGoogleGenerativeAI({ apiKey: input.apiKey, model: input.model });
  const client = (chatModel as unknown as { client: GenerativeClient }).client;
  const store = createSignatureStore();
  const generateContent = client.generateContent.bind(client);
  const generateContentStream = client.generateContentStream.bind(client);

  client.generateContent = async (request, ...rest) => {
    const result = await generateContent(store.restore(request), ...rest);
    store.record(result.response);
    return result;
  };

  client.generateContentStream = async (request, ...rest) => {
    const result = await generateContentStream(store.restore(request), ...rest);

    async function* recording() {
      for await (const chunk of result.stream) {
        store.record(chunk);
        yield chunk;
      }
    }

    return { ...result, stream: recording() };
  };

  return chatModel;
}
