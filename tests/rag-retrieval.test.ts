import { afterEach, describe, expect, it, vi } from "vitest";

import { ragService } from "@/services/rag/rag.service";

const rpc = vi.fn<(name: string, params: unknown) => Promise<object>>(async () => ({
  data: [{ content: "text", metadata: { userId: "me" }, similarity: 0.9 }],
  error: null,
}));

vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/env", () => ({ env: { GEMINI_API_KEY: "test-key", GEMINI_MODEL: "" } }));

afterEach(() => vi.unstubAllGlobals());

describe("retrieveRelevantChunks", () => {
  it("searches with a filter scoped to the user", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ embeddings: [{ values: new Array(768).fill(0.1) }] }),
    );

    const matches = await ragService.retrieveRelevantChunks({
      userId: "me",
      query: "q",
      fileId: "file-1",
    });

    expect(matches).toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith(
      "match_documents",
      expect.objectContaining({ filter: { userId: "me", fileId: "file-1" }, match_count: 4 }),
    );
  });
});
