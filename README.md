# SEO Doctor (Phases 1 & 2)

A technical SEO auditing web app supporting **single-page audits (Phase 1)** and **full-site crawls up to 50 pages (Phase 2)**. Enter a public `http://` or `https://` URL to queue an asynchronous audit and receive prioritized, actionable diagnostics with evidence and fix steps.

> **Important:** SEO Doctor reports technical diagnostics and widely accepted on-page best practices. Fixing flagged issues can improve crawlability and user experience, **but SEO Doctor never promises or guarantees search rankings or traffic.**

---

## What Is Included (Phases 1 & 2 Only)

Phases 3 and 4 have not been built.

### Phase 1 — Single-Page Audit
- **Landing page (`/`)** with single-page vs. full-site selector.
- **API routes:**
  - `POST /api/scans` — accepts `{ url, mode?: 'single' | 'site' }` (defaults to `'single'`), validates URL & host (blocking private/reserved IPs), enforces per-client HMAC rate limits (stricter separate bucket for `'site'`), saves to MongoDB, and enqueues onto the appropriate dedicated BullMQ queue (`202 Accepted`).
  - `GET /api/scans/:id` — returns status (`queued`, `running`, `completed`, `failed`), progress, summary, start-page checks, site-wide checks, and Core Web Vitals (internal fields `clientKey`, `jobId`, and `activeAttemptId` are stripped).
- **15 modular SEO checks** under `src/lib/checks/`, each returning strictly:
  `{ id, category, status: 'pass' | 'warn' | 'fail' | 'not_checked', severity, evidence, howToFix }`
- **Fixed-weight deterministic scoring (`src/lib/scoring/calculateScore.ts`):** fixed severity weights regardless of outcome; `not_checked` checks are excluded from the denominator. In site-crawl mode, the UI explicitly states the **0–100 score covers the start page only**.
- **Core Web Vitals (strictly separated):** CrUX API for real-user **field** data (`LCP`, `INP`, `CLS`) and PageSpeed Insights API for synthetic **lab** data (`LCP`, `CLS`, `TBT`, performance score). **TBT is never presented as INP.**
- **Playwright JS-rendering fallback** routed through an IP-pinning local egress proxy.
- **Swappable LLM service (`src/lib/services/llm.ts`)** exposing an interface with a `MockLlmProvider` and untrusted-content delimiter escaping.

### Phase 2 — Site Crawl & Chosen URLs (Up to Server Cap, Default 500)
- **Scan scopes (`mode`):** `single` (one page), `list` (chosen URLs, one per line), or `site` (full same-host crawl + sitemap index discovery).
- **Unlimited by default (`src/lib/crawler/scaling.ts`):** All site scans check **all pages** by default with no presets and no hidden caps on total duration, crawl depth, sitemap files/depth/URLs, Playwright page count, or external links. `CRAWL_MAX_PAGES_LIMIT` is kept solely as an optional server cap (`0` or unset = unlimited). Per-request timeouts, response size limits, `robots.txt`, per-host delay, SSRF protection, URL-trap detection, and Cancel remain active.
- **Dedicated queue & worker (`seo-doctor-site-scans`):** Multi-page `site` and `list` scans never block single-page audits (`seo-doctor-scans`).
- **Owner token authorization (`src/lib/security/ownerToken.ts`):** `POST /api/scans` returns a one-time secret `ownerToken` (stored hashed via SHA-256 in MongoDB). `cancel`, `rescan`, and on-demand `vitals` endpoints require `X-Scan-Owner-Token` (`403` otherwise); shared report links are view-only.
- **Cancel keeping partial results:** `POST /api/scans/:id/cancel` stops queued/running crawls cooperatively, preserving already-crawled pages and marking the scan `cancelled` / `isPartial: true`.
- **Per-page checks & on-demand vitals:**
  - All 15 page-level checks run on every crawled page with its own score (`CrawlPage`), while CrUX & PageSpeed run per page **only when the user clicks** (saving API quota).
  - If a page requires JavaScript rendering and the Playwright budget is exhausted, DOM content checks are marked `not_checked` (never run on the empty HTML shell) and the scan is marked partial.
  - External links are checked **once per unique URL per scan** and cached (no per-scan cap). Unchecked/unverifiable links return `not_checked` (never `pass`); confirmed broken links still return `fail`.
  - HTTP `403`, `429`, `5xx`, and timeouts stay `"could not verify"` (`unverifiable` / `not_checked`) and never lower any score.
- **Site Health Score (SEO Doctor's own measure — not a Google score):**
  ```text
  siteHealthScore = round(0.70 * avgPageScore + 0.30 * siteChecksScore)
  ```
  `not_checked` checks are excluded from denominators; partial scans are explicitly labeled partial with `pages checked vs found`.
- **Dashboard & API:**
  - `GET /api/scans/:id/pages` — server-side paginated page table (`25`/`50`/`100` rows per page) with ReDoS-safe search, filters, and sorting.
  - `GET /api/scans/:id/pages/:pageId` — full page detail view with evidence, `howToFix`, **Rescan this page** (`20/hour` bucket), and on-demand **Load CrUX & PageSpeed** (`30/hour` bucket).
  - `GET /api/scans/:id/issues` — issues grouped by severity across checked pages and site-wide checks.
  - `GET /api/scans/:id/export?scope=pages|issues` — CSV export neutralized against spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript (strict), Tailwind CSS v4
- **Custom Server:** Node.js (`server.ts` via `tsx`) for HMAC-signed verified TCP peer IPs
- **Queues & Workers:** BullMQ + Redis (`ioredis`) — separate single-page and site-crawl queues
- **Database:** MongoDB + Mongoose (`scans` and `crawl_pages` collections)
- **HTML & JS Rendering:** Cheerio, Playwright (lazy-loaded fallback)
- **Web Vitals:** Google CrUX API (field) & PageSpeed Insights API (lab)
- **Testing:** Vitest

---

## Quick Start

```bash
npm install
cp .env.example .env             # Set IP_HASH_SECRET (openssl rand -hex 32)
npx playwright install chromium  # Optional: enables JS-rendering fallback
docker compose up -d             # Start MongoDB & Redis
npm run dev                      # Terminal 1: Next.js via server.ts
npm run worker                   # Terminal 2: single-page + site-crawl workers
```

Open `http://127.0.0.1:3000`.

---

## Key Environment Variables

| Variable | Description |
|---|---|
| `HOSTNAME` / `PORT` | Custom server bind address and port (default `127.0.0.1:3000`; use `0.0.0.0` inside a firewalled container behind a proxy) |
| `MONGODB_URI` / `REDIS_URL` | MongoDB and Redis connection strings |
| `IP_HASH_SECRET` | Secret key (≥ 16 chars, required in production) for HMAC-SHA256 client IP hashing |
| `TRUSTED_PROXY_IPS` | Comma-separated IPs/CIDRs of trusted reverse proxies allowed to set forwarding headers |
| `CLIENT_IP_HEADER` | Optional single-value IP header overwritten by your trusted proxy (e.g. `X-Real-IP`, `CF-Connecting-IP`) |
| `DISABLE_RATE_LIMIT` | Default `false`. Turns off scan rate limiting **only** when `NODE_ENV` is explicitly `"development"`; logs a warning and stays enabled in every other environment. Never affects SSRF protection or crawler per-host delay/concurrency limits. |
| `RATE_LIMIT_MAX_SCANS` / `RATE_LIMIT_WINDOW_SECONDS` | Per-client single-page audit limit (default `10 / 3600s`) |
| `RATE_LIMIT_MAX_SITE_SCANS` / `RATE_LIMIT_SITE_WINDOW_SECONDS` | Stricter per-client site crawl limit (default `2 / 3600s`) |
| `SCAN_WORKER_CONCURRENCY` / `SITE_SCAN_WORKER_CONCURRENCY` | Dedicated worker concurrency (default `2` single, `1` site) |
| `CRAWL_MAX_PAGES_LIMIT` | Optional server cap for multi-page scans (`0` or unset = **unlimited**). No other crawl caps exist for total duration, depth, sitemap files/depth/URLs, Playwright pages, or external links. |
| `CRAWL_BATCH_SIZE` | Persistent MongoDB queue batch size (`crawl_queue_items`, default `10`). Keeps memory flat and lets a restarted worker resume where it stopped. |
| `CRAWL_CONCURRENCY` / `CRAWL_HOST_DELAY_MS` | Global Redis-enforced per-host concurrency (`2`) and delay (`350ms`) |
| `CRAWL_BACKOFF_MAX_RETRIES` | Retries per URL on `429`/`503` (default `2`) |
| `PLAN_FREE_SITE_SCANS_PER_WEEK` | Free plan combined site + Chosen-URLs scans per ISO week (default `3`, resets Monday `00:00 UTC`). Pro/Agency site scans and all AI suggestions stay monthly. |
| `FETCH_TIMEOUT_MS` / `FETCH_MAX_BYTES` | Per-request timeout (`10000ms`) and response size cap (`2 MB`) |
| `CRUX_API_KEY` / `PAGESPEED_API_KEY` | Optional Google API keys (clearly labeled unavailable if unset) |

---

## Security & Deployment Notes

- **Verified client IP (`server.ts`, `peerHeaders.ts`, `clientIp.ts`):** `npm run dev` and `npm start` run through `server.ts`, which strips any client-supplied internal peer headers from both `req.headers` and `req.rawHeaders`, reads `req.socket.remoteAddress`, and signs it with an in-process HMAC secret. Route handlers fail closed with HTTP `500` if no verified peer IP is present (never collapsing clients into `"unknown"`). Behind a reverse proxy, set `TRUSTED_PROXY_IPS`, configure the proxy to overwrite `CLIENT_IP_HEADER` (or append to `X-Forwarded-For`), and firewall the Node port so clients cannot bypass the proxy.
- **SSRF protection (`urlValidator.ts`, `safeFetch.ts`, `egressProxy.ts`):** Only `http:`/`https:` URLs are allowed; private, loopback, link-local, metadata, CGNAT, reserved, and IPv4-mapped IPv6 addresses are blocked (fail closed on any blocked DNS record). `safeFetch` and Playwright's authenticated local egress proxy (`bypass: '<-loopback>'`, QUIC/WebRTC disabled, service workers blocked, WebSockets blocked) pin the resolved IP on every connection and redirect hop.
- **Untrusted content:** Rendered strictly with React auto-escaping (no `dangerouslySetInnerHTML`) and sanitized/escaped in delimiter tags inside `src/lib/services/llm.ts`.

---

## Scripts

```bash
npm run dev        # Start custom server in dev mode (tsx server.ts)
npm run start      # Start custom server in production mode
npm run worker     # Start single-page + site-crawl BullMQ workers
npm test           # Run Vitest suite (36 test files including egress proxy)
npm run typecheck  # TypeScript strict check (tsc --noEmit)
npm run lint       # ESLint
npm run build      # Production Next.js build
```

---

### Phase 3 — Gemini Fix Suggestions (On Demand)
- **Provider (`src/lib/services/llm.ts`):** `GeminiLlmProvider` implements `LlmProvider` using `GEMINI_API_KEY` and `GEMINI_MODEL` (default `gemini-3.5-flash-lite`) strictly server-side via the `x-goog-api-key` header. Set `LLM_PROVIDER=gemini` to enable live calls; `LLM_PROVIDER=mock` remains safe for tests/dev.
- **Thinking & truncation:** Configures `thinkingConfig: { thinkingLevel: 'MINIMAL', includeThoughts: false }`, ignores `thought: true` parts, counts `thoughtsTokenCount` toward quotas, and treats `finishReason: 'MAX_TOKENS'` as a `TRUNCATED_OUTPUT` error (never cached, still billed for actual usage).
- **Real image alt text (`src/lib/services/imageFetch.ts`):** Fetches the actual image through `safeFetch` with strict raster MIME allowlist (`image/jpeg`, `image/png`, `image/webp`, `image/gif`), magic-byte verification, and `LLM_MAX_IMAGE_BYTES` cap (default `2 MB`). Refuses to suggest alt text if the image cannot be fetched.
- **JSON-LD sanitization:** Recursively **removes** unverified prices, `offers`, ratings, `aggregateRating`, and reviews not present verbatim in the scanned page content (not just warning). All outputs are validated with Zod and rendered strictly as plain text / `<pre><code>` (never HTML).
- **Owner-only, cached & quota-protected:**
  - `POST /api/scans/:id/suggest-fix` and `POST /api/scans/:id/pages/:pageId/suggest-fix` require valid `X-Scan-Owner-Token` (`403` otherwise; shared links are view-only).
  - Results are cached in MongoDB (`fix_suggestions`, 30-day TTL). Cache hits skip Gemini and quota usage.
  - Atomic Redis Lua reservations enforce daily request, per-client token, and global token caps *before* calling Gemini, then adjust to exact billed usage (including `thoughtsTokenCount`).
  - Stack selector generates steps for **WordPress**, **Next.js**, or **Plain HTML**.

---

## Roadmap (Not Built Yet)

- **Phase 4:** User accounts, scan history, scheduled rescans, and Google Search Console integration.
# SEO-Doctor
# SEO-Doctor
# SEO-Doctor
