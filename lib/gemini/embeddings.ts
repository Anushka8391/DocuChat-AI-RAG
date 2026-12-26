import { Embeddings } from "@langchain/core/embeddings";

// The installed @langchain/google-genai cannot set the output dimensionality, so this
// calls the REST API directly. The `documents.embedding` column is vector(768).
export const EMBEDDING_MODEL = "gemini-embedding-2";
export const EMBEDDING_DIMENSIONS = 768;

const API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const MAX_BATCH_SIZE = 100;

type BatchEmbedResponse = {
  embeddings?: Array<{ values?: number[] }>;
};

// gemini-embedding-2 has no `taskType`; the task is stated as a prefix in the text.
export function formatQueryText(query: string) {
  return `task: search result | query: ${query}`;
}

export function formatDocumentText(text: string) {
  return `title: none | text: ${text}`;
}

export class GeminiEmbeddings extends Embeddings {
  private readonly apiKey: string;

  constructor(fields: { apiKey: string; maxRetries?: number }) {
    super({ maxRetries: fields.maxRetries ?? 2 });
    this.apiKey = fields.apiKey;
  }

  async embedQuery(query: string): Promise<number[]> {
    const [vector] = await this.embedBatch([formatQueryText(query)]);
    return vector;
  }

  async embedDocuments(documents: string[]): Promise<number[][]> {
    const vectors: number[][] = [];

    for (let start = 0; start < documents.length; start += MAX_BATCH_SIZE) {
      const batch = documents.slice(start, start + MAX_BATCH_SIZE).map(formatDocumentText);
      vectors.push(...(await this.embedBatch(batch)));
    }

    return vectors;
  }

  private async embedBatch(texts: string[]): Promise<number[][]> {
    const model = `models/${EMBEDDING_MODEL}`;

    const payload = await this.caller.call(async () => {
      const response = await fetch(`${API_BASE_URL}/${model}:batchEmbedContents`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model,
            content: { parts: [{ text }] },
            embedContentConfig: { outputDimensionality: EMBEDDING_DIMENSIONS },
          })),
        }),
        signal: AbortSignal.timeout(30_000),
      });

      if (!response.ok) {
        // `status` lets the caller skip retries for non-transient errors.
        throw Object.assign(new Error(`Embedding request failed with status ${response.status}.`), {
          status: response.status,
        });
      }

      return (await response.json()) as BatchEmbedResponse;
    });

    const vectors = payload.embeddings?.map((item) => item.values ?? []) ?? [];

    if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
      throw new Error("The embedding API returned an unexpected response.");
    }

    return vectors;
  }
}
