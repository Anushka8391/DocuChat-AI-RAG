import { afterEach, describe, expect, it, vi } from "vitest";

import { GeminiEmbeddings } from "@/lib/gemini/embeddings";

function fakeFetch(dimensions = 768) {
  return vi.fn(async (_url: string, init: RequestInit) => {
    const { requests } = JSON.parse(String(init.body));

    return Response.json({
      embeddings: requests.map(() => ({ values: new Array(dimensions).fill(0.1) })),
    });
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("GeminiEmbeddings", () => {
  it("requests 768 dimensions and keeps the key out of the URL", async () => {
    const fetchMock = fakeFetch();
    vi.stubGlobal("fetch", fetchMock);

    const vector = await new GeminiEmbeddings({ apiKey: "test-key" }).embedQuery("hello");

    expect(vector).toHaveLength(768);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:batchEmbedContents",
    );
    expect(init.headers).toMatchObject({ "x-goog-api-key": "test-key" });
    expect(JSON.parse(String(init.body)).requests[0]).toEqual({
      model: "models/gemini-embedding-2",
      content: { parts: [{ text: "task: search result | query: hello" }] },
      embedContentConfig: { outputDimensionality: 768 },
    });
  });

  it("splits documents into batches of 100", async () => {
    const fetchMock = fakeFetch();
    vi.stubGlobal("fetch", fetchMock);

    const vectors = await new GeminiEmbeddings({ apiKey: "k" }).embedDocuments(
      Array.from({ length: 205 }, (_, index) => `chunk ${index}`),
    );

    expect(vectors).toHaveLength(205);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("rejects vectors of the wrong size", async () => {
    vi.stubGlobal("fetch", fakeFetch(3072));

    await expect(new GeminiEmbeddings({ apiKey: "k" }).embedQuery("x")).rejects.toThrow(
      "unexpected response",
    );
  });
});
