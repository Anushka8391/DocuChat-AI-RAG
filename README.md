# DocuChat AI

Upload a PDF, Markdown or text file and ask questions about it. A LangChain tool-calling
agent on Google Gemini retrieves the relevant chunks from Supabase (Postgres with pgvector).

## Features

- Google sign-in through Supabase Auth
- PDF, Markdown and TXT upload (5 MB limit) to a private storage bucket
- Retrieval over your own uploads, filtered by user and, when a file is attached, by file
- Agent tools: document search, calculator, date and time, weather (Open-Meteo)
- Markdown replies with code highlighting and regenerate
- Chat list with search, rename and delete, kept in browser storage per account
- Messages also saved to Postgres
- Light and dark themes
- Per-user custom instructions through `/api/settings/system-prompt` (no screen for it yet)

Limitations:

- Replies are generated in full, then sent to the browser in small pieces.
- Source references are not displayed in the interface.
- The chat list is not loaded from the database, so it does not follow you across devices.
- Files cannot be deleted or re-indexed from the app.
- There is no rate limiting.

## Architecture

```mermaid
flowchart LR
  UI[Next.js chat UI] --> Proxy[proxy.ts: session check]
  Proxy --> Files["/api/files"]
  Proxy --> Chat["/api/chat"]
  Files --> Storage[(Supabase Storage)]
  Files --> Index[Split into chunks]
  Index --> Embed[gemini-embedding-2, 768 dimensions]
  Embed --> Docs[(documents, pgvector)]
  Chat --> History[(conversations and messages)]
  Chat --> Agent[LangChain agent on Gemini]
  Agent --> Search[Document search]
  Search --> Docs
  Agent --> Tools[Calculator, date and time, weather]
```

`lib/gemini/` holds two small adapters needed because the project is on LangChain 0.3:

- `embeddings.ts` calls the embedding API directly to request 768 dimensions.
- `chat-model.ts` returns Gemini 3 thought signatures and function call ids during tool use.

## Setup

Requires Node.js 22.12 or later, a Supabase project and a Gemini API key.

```bash
git clone https://github.com/Anushka8391/DocuChat-AI-RAG.git
cd DocuChat-AI-RAG
npm ci
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

In Supabase, enable the Google provider under Authentication and add
`http://localhost:3000/auth/callback` to the allowed redirect URLs.

## Environment variables

| Name | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Server-side database and storage access |
| `GEMINI_API_KEY` | yes | Chat and embeddings |
| `GEMINI_MODEL` | no | Default chat model; must be in `lib/models.ts` |

`OPENAI_API_KEY` and `OPENAI_MODEL` are still read as fallbacks for older deployments.

## Database migrations

Run these in the Supabase SQL editor, in this order:

1. `supabase/migrations/20260410_create_profiles.sql`
2. `supabase/migrations/20260410_create_uploaded_files.sql`
3. `supabase/migrations/20260411_add_system_prompt_to_profiles.sql`
4. `supabase/migrations/20260411_create_chat_history.sql`
5. `supabase/migrations/20260411_create_rag_documents.sql`
6. `supabase/migrations/20261226_enable_rls_documents.sql`

Embeddings made by different models cannot be compared. If `documents` holds rows from
`text-embedding-004`, delete them and upload those files again.

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

The tests replace Gemini and Supabase with fakes, so they need no keys and do not show
that the live services accept the requests.

## Deployment

On Vercel (or any Node.js host):

1. Apply the migrations above to the production database.
2. Set the required environment variables in the project settings.
3. Add `https://your-domain/auth/callback` to the Supabase redirect URLs, and set the
   Supabase callback URL as an authorised redirect URI in the Google OAuth client.
4. Deploy, sign in, upload a small file and ask a question about it.

## License

MIT. See [LICENSE](LICENSE).
