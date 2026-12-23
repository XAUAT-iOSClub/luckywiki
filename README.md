This is a [Next.js](https://nextjs.org) project for LuckyWiki.

## Getting Started

Start by copying the example environment file and filling in the values you need:

```bash
cp .env.example .env
```

Then run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the app immediately after that. Changes update automatically in development.

## Site Settings

Basic site metadata is configured with environment variables instead of the database.

```bash
SITE_NAME=LuckyWiki
SITE_DESCRIPTION=A lightweight knowledge base for your team
SITE_LOGO_URL=https://example.com/logo.png
SITE_FAVICON_URL=https://example.com/favicon.ico
SITE_FOOTER_COPYRIGHT=© 2026 LuckyWiki
SITE_FOOTER_ICP=
```

Notes:

- Update these in your deployment environment, then restart or redeploy the app.
- `SITE_LOGO_URL`, `SITE_FAVICON_URL`, `SITE_FOOTER_COPYRIGHT`, and `SITE_FOOTER_ICP` are optional.
- If `SITE_FAVICON_URL` is empty, the app falls back to `/favicon.ico`.

## Authentication

LuckyWiki supports email/password sign-in by default. You can also enable GitHub and a custom OIDC provider.

Set these server-side environment variables to enable the optional providers:

```bash
BETTER_AUTH_URL=http://localhost:3000
BETTER_AUTH_SECRET=change-me

# GitHub login
GITHUB_CLIENT_ID=your-github-client-id
GITHUB_CLIENT_SECRET=your-github-client-secret

# Custom OIDC login
OIDC_DISCOVERY_URL=https://issuer.example/.well-known/openid-configuration
OIDC_CLIENT_ID=your-oidc-client-id
OIDC_CLIENT_SECRET=your-oidc-client-secret

# Optional. Defaults to "SSO" in the UI.
OIDC_PROVIDER_NAME=Campus SSO
```

Provider callback URLs:

- GitHub: `/api/auth/callback/github`
- OIDC: `/api/auth/oauth2/callback/oidc`

Notes:

- Email/password remains available even when GitHub or OIDC are disabled.
- GitHub and OIDC buttons only appear when the required provider environment variables are fully configured.
- Third-party accounts are linked automatically only when the provider returns a verified email address that matches an existing user.
- `BETTER_AUTH_SECRET` signs sessions. In production, sign-in and every admin request fail with an error if it is missing or still one of the example values from this repository. Generate one with `openssl rand -base64 32`.

## Image Hosting

The admin article editor can upload images and insert the Markdown image link automatically.

### Vercel Blob

If you use Vercel Blob, set this server-side environment variable:

```bash
BLOB_READ_WRITE_TOKEN=vercel_blob_rw_xxx

# Optional object key prefix inside the blob store.
IMAGE_HOSTING_PATH_PREFIX=wiki-assets

# Optional upload size limit in bytes. Defaults to 5242880 (5 MB).
IMAGE_UPLOAD_MAX_BYTES=5242880
```

### S3-Compatible Providers

If you use AWS S3, Cloudflare R2, MinIO, or another S3-compatible provider, set these variables instead:

```bash
IMAGE_HOSTING_BUCKET=your-bucket
IMAGE_HOSTING_REGION=auto
IMAGE_HOSTING_ACCESS_KEY_ID=your-access-key
IMAGE_HOSTING_SECRET_ACCESS_KEY=your-secret-key

# Optional but recommended when you front the bucket with a CDN or custom domain.
IMAGE_HOSTING_PUBLIC_URL_BASE=https://cdn.example.com/wiki-assets

# Optional for Cloudflare R2, MinIO, and other S3-compatible services.
IMAGE_HOSTING_ENDPOINT=https://<account-or-host-endpoint>

# Optional object key prefix inside the bucket.
IMAGE_HOSTING_PATH_PREFIX=wiki-assets

# Optional upload size limit in bytes. Defaults to 5242880 (5 MB).
IMAGE_UPLOAD_MAX_BYTES=5242880
```

Notes:

- Uploads require an author or root admin session; every upload is recorded in the media library.
- Vercel Blob uses `BLOB_READ_WRITE_TOKEN` and does not need the S3-style `IMAGE_HOSTING_*` credentials.
- S3-compatible buckets or CDN origins must be publicly readable, otherwise uploaded Markdown image URLs will not render.
- If your storage endpoint is private or internal, set `IMAGE_HOSTING_PUBLIC_URL_BASE` to the public CDN/domain that serves the uploaded files.

## Media Library

Every image uploaded through the admin editor is recorded in the media library
(`/admin/media`), where authors can browse, search, inspect reference counts,
copy Markdown/URLs, and delete assets.

Lifecycle:

- Uploading writes a `media_assets` row *and* the blob. If the row cannot be
  written, the uploaded object is removed again.
- Saving an article parses its Markdown/HTML body and reconciles
  `media_references`, so the reference count always reflects the current
  content. Revision history is intentionally excluded from reference counts;
  restoring a revision re-syncs the references.
- Deleting an article cascades its references. Once an asset has no references
  and has not been used for the grace period, orphan cleanup can remove it
  from storage.
- Authors can delete their own unused uploads. Root admins can force-delete an
  asset that is still in use (the UI warns that article images will break).

Configuration:

```bash
# Unused assets older than this many days are eligible for cleanup.
MEDIA_ORPHAN_GRACE_DAYS=7

# Required for the Vercel Cron cleanup route.
CRON_SECRET=change-me
```

`vercel.json` registers a daily cron job (`0 3 * * *` UTC) that calls
`/api/cron/media-cleanup` with `Authorization: Bearer $CRON_SECRET`. The route
fails closed when `CRON_SECRET` is missing. Root admins can also run a dry-run
and cleanup from the media library page.

Backfill existing images and rebuild references:

```bash
# Register image URLs already referenced by articles, then rebuild references.
npm run media:sync -- --import-existing

# Preview first if you prefer.
npm run media:sync -- --import-existing --dry-run

# Retry size/type metadata for imported files whose HEAD request failed.
npm run media:sync -- --refresh-metadata
```

Cleanup commands:

```bash
# Preview orphan assets that exceed the grace period.
npm run media:cleanup -- --dry-run

# Delete them (optionally override the grace period).
npm run media:cleanup -- --grace-days=0

# Audit storage for untracked, unreferenced legacy objects. Requires a
# non-empty IMAGE_HOSTING_PATH_PREFIX so unrelated files are protected.
npm run media:cleanup -- --scan-storage --dry-run
```

## Article Image Import

When importing Markdown articles from disk, run the image pass first so local image references are converted to WebP, uploaded, and rewritten in place:

```bash
npm run articles:import-images -- articles
npm run articles:import -- articles
```

Use `--dry-run` on either command to preview without writing files.

After importing articles, register the uploaded images and rebuild media
references:

```bash
npm run media:sync -- --import-existing
```

## Wiki Agent

The wiki agent answers questions only from published wiki content and links back to the relevant articles.
It now uses a LangGraph-based runtime with read-only tools for semantic search, article lookup, related articles, recent updates, and path/category navigation.

Set these server-side environment variables before using it:

```bash
OPENAI_API_KEY=your-openai-api-key

# Optional. Defaults to gpt-4.1-mini.
OPENAI_RESPONSES_MODEL=gpt-4.1-mini

# Optional. Defaults to text-embedding-3-small.
OPENAI_EMBEDDING_MODEL=text-embedding-3-small

# Optional when you proxy OpenAI through a compatible gateway. The root URL
# is also accepted and will be normalized to its `/v1` API endpoint.
OPENAI_API_BASE_URL=https://api.openai.com/v1
```

The chat model and embedding model must both be enabled and priced in the
gateway. If the gateway does not provide embeddings, chat still works with
article/path tools, but semantic retrieval and `npm run agent:index` cannot
run until an embedding model is configured.

After adding the variables, backfill embeddings for existing published articles:

```bash
npm run agent:index
```

### Background embedding jobs

Article create, update, and publish actions enqueue embedding synchronization on
Vercel Queues, so the editor response no longer waits for chunking or the
embedding provider. The worker is registered in `vercel.json` as the
`article-embedding-sync` topic. Link the Vercel project and pull its
environment before running it locally:

```bash
vc link
vc env pull
```

The queue SDK uses Vercel OIDC and the deployment region automatically in
production. Retries use exponential backoff and a message is discarded after
five failed delivery attempts; inspect the Vercel Queue dashboard for failed
jobs.

### Distributed rate limiting

MCP API keys and anonymous public search requests use a shared Upstash Redis
sliding window. Configure these server-only variables in every environment:

```bash
UPSTASH_REDIS_REST_URL=https://your-database.upstash.io
UPSTASH_REDIS_REST_TOKEN=your-upstash-token
```

Search is limited to 30 requests per minute per forwarded client IP. MCP keeps
the configured per-key hourly limit. Production requests fail closed with a
service-unavailable response if Upstash is not configured.

### Database migrations

Normal builds, including the Vercel build command, generate Prisma Client and
build Next.js without applying migrations. Run schema changes as a separate
release step before deploying code that requires them.

In the migration shell, export the direct connection URL from your environment's
secret store. Independently set the intended host, port, database, and schema in
`MIGRATION_TARGET`. For example, for a disposable local database:

```bash
export DIRECT_DATABASE_URL='postgresql://postgres:postgres@localhost:5432/luckywiki'
export MIGRATION_TARGET='localhost:5432/luckywiki?schema=public'
pnpm db:migrate:status
pnpm db:migrate
pnpm db:migrate:status
```

The commands require both exported variables and check that their targets match
before starting Prisma. Status can exit nonzero when migrations are pending.
Use the direct endpoint and verify it with your database provider when applicable.
The app runtime uses `DATABASE_URL`, which can point to a transaction pooler.
A fresh database needs `pg_search`, `vector`, and `pg_trgm` for the full chain.
To test only the existing archive migration, use a newly created disposable
local database and run the fixture below. It applies the migration twice and
checks an existing article and all three archive-related log actions.

```bash
psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 55439 -U postgres \
  -d luckywiki_archive_test -f tests/article-archive-migration.sql
```

### ParadeDB hybrid retrieval

For production search, point `DATABASE_URL` at a ParadeDB instance and apply
the latest Prisma migration. It enables `pg_search` BM25 indexes for article
and chunk text plus a `pgvector` HNSW index for chunk embeddings. The wiki
search endpoint uses BM25 first, while the agent fuses BM25 lexical recall
with cosine-similarity ANN results. If either extension or its index is not
available yet, the existing `pg_trgm` and application-level cosine fallbacks
remain active.

```bash
pnpm db:migrate
npm run agent:index
```

When the database is behind a busy pooler, the embedding writer accepts
optional transaction tuning variables (milliseconds):

```bash
PRISMA_TRANSACTION_MAX_WAIT_MS=15000
PRISMA_TRANSACTION_TIMEOUT_MS=60000
```

If your ParadeDB endpoint is plain TCP (common for self-hosted instances),
remove the `sslmode` query parameter from `DATABASE_URL`.

If Prisma reports `P3018` for the ParadeDB migration, first inspect the failed
migration and reconcile any partial changes. After confirming it is safe to
retry, mark that migration as rolled back and rerun the guarded deploy command
in the same migration shell:

```bash
pnpm prisma migrate resolve --rolled-back 20260829090000_paradedb_hybrid_search
pnpm db:migrate
```

The vector index stores one 1024-dimensional embedding per chunk. Keep
`AGENT_EMBEDDING_DIMENSIONS=1024` (the default). For a gateway whose embedding
model already returns 1024 dimensions, leave `OPENAI_EMBEDDING_DIMENSIONS`
unset. For OpenAI `text-embedding-3-*`, set it to `1024` so the API requests a
matching vector. After deploying the embedding-consolidation migration, run
`npm run agent:index` once to regenerate any legacy chunks that used a
different dimension. Set `OPENAI_EMBEDDING_TIMEOUT_MS` if an embedding gateway
needs a request timeout other than the default 60 seconds. Chat retrieval has
its own budget: `AGENT_RETRIEVAL_TIMEOUT_MS` (default 3500 ms) bounds the
embedding call before falling back to BM25, and `AGENT_MODEL_TIMEOUT_MS`
(default 45000 ms) caps one Agent model stream. `pnpm agent:index` processes
four articles in parallel by default; set `AGENT_REINDEX_CONCURRENCY` to a
value from 1 to 8 if the gateway needs a different request rate.

## Database Seed

To create the initial root account and default home article:

```bash
pnpm prisma db seed
```

Seed behavior is controlled by:

```bash
ROOT_EMAIL=root@luckywiki.local
ROOT_PASSWORD=ChangeMe123!
ROOT_NAME=LuckyWiki Root
```

## Revision History

Every article save writes an immutable snapshot of the article's title and
Markdown to `article_revisions`. Editors can use the **Revision history** button
in the article editor toolbar (or `/admin/articles/<id>/history`) to browse
versions, inspect a line-level diff, and restore an older version. Restoring
creates another snapshot, so the content being replaced is never lost.

The migration backfills one baseline revision for every existing article at
deploy time. Audit logs continue to store only article metadata
(title/path/status), never the body. Revisions grow with edits, so prune old
rows periodically if storage becomes a concern.

## Path Changes and Redirects

Changing an article's `path` moves the page **and its whole path prefix
subtree** (drafts included). Every moved path is recorded in
`article_redirects`, and the proxy answers old URLs with a real `308` to the
article's current location, so bookmarks, shared links and search engines keep
working. Archived targets answer `410`; drafts never leak. Folder renames are
the same operation applied to a prefix and are available to ROOT users in
`/admin/taxonomy` → Content structure. Internal links can be rewritten in the
same transaction, and a `article.moved` webhook event is emitted.

- Behaviour details, API semantics and a manual QA checklist: [`docs/PATH-CHANGE-AND-REDIRECTS.md`](docs/PATH-CHANGE-AND-REDIRECTS.md)
- Step-by-step local acceptance script (AC-1 ~ AC-16, DB inspection, cleanup): [`docs/LOCAL-VERIFICATION.md`](docs/LOCAL-VERIFICATION.md)
- Automated F/G/H/I check against a running instance: `ROOT_EMAIL=... ROOT_PASSWORD=... node scripts/verify-path-change.mjs`
- Local setup applies the schema with `pnpm exec prisma db push` (this checkout
  has no migration baseline) or `pnpm exec prisma migrate deploy` on databases
  that already track migrations.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Tests

```bash
pnpm lint && pnpm typecheck && pnpm test
```

`pnpm test:e2e` checks a running server together with its database. It writes
test data, so it only accepts local addresses and never reads `DATABASE_URL`:

```bash
E2E_BASE_URL=http://localhost:3000 \
E2E_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/luckywiki_test \
pnpm test:e2e
```

CI runs it against ParadeDB and Redis containers, see `.github/workflows/ci.yml`.
