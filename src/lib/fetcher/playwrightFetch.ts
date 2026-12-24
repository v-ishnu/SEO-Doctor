import { getEnv } from '@/lib/env';
import { startEgressProxy } from '@/lib/security/egressProxy';
import { validateAndNormalizeUrl } from '@/lib/security/urlValidator';

export interface PlaywrightFetchResult {
  url: string;
  status: number;
  html: string;
  responseTimeMs: number;
  headers: Record<string, string>;
}

/**
 * Fetches a JavaScript-rendered page using headless Chromium routed strictly
 * through the local IP-pinning egress proxy.
 *
 * Security invariants:
 * - SSRF protection is enforced by the egress proxy (not page.route), with
 *   <-loopback> disabling Chromium's implicit proxy bypass for localhost.
 * - Service workers are blocked at the browser context level.
 * - WebSockets are blocked both at the proxy (HTTP Upgrade) and via Playwright
 *   WebSocket route abortion (for wss:// inside TLS tunnels).
 */
export async function fetchWithPlaywright(
  rawUrl: string,
  options: { timeoutMs?: number; userAgent?: string } = {}
): Promise<PlaywrightFetchResult> {
  const env = getEnv();
  const timeoutMs = options.timeoutMs ?? env.PLAYWRIGHT_TIMEOUT_MS;
  const userAgent = options.userAgent ?? env.SCAN_USER_AGENT;
  const validatedUrl = validateAndNormalizeUrl(rawUrl).toString();

  const proxy = await startEgressProxy({
    timeoutMs,
    maxBytes: env.PLAYWRIGHT_PROXY_MAX_BYTES,
    allowedPorts: [80, 443],
  });

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: true,
    proxy: {
      server: proxy.url,
      username: proxy.username,
      password: proxy.password,
      // Disable Chromium's implicit loopback bypass so even 127.0.0.1/localhost
      // traffic must traverse the egress proxy and be blocked.
      bypass: '<-loopback>',
    },
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-quic', // Force TCP through the HTTP/CONNECT proxy (no UDP bypass)
      '--disable-webrtc',
    ],
  });

  const startedAt = Date.now();
  try {
    const context = await browser.newContext({
      userAgent,
      serviceWorkers: 'block',
      ignoreHTTPSErrors: false,
      javaScriptEnabled: true,
      acceptDownloads: false,
    });

    // Defense-in-depth WebSocket block for encrypted wss:// inside CONNECT tunnels.
    if (typeof context.routeWebSocket === 'function') {
      await context.routeWebSocket(/.*/, (ws) => {
        void ws.close({ code: 1008, reason: 'WebSockets are blocked during audits.' });
      });
    }

    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);

    // Prevent script-initiated WebSocket connections at the JS runtime level too.
    await page.addInitScript(() => {
      const BlockedWebSocket = function BlockedWebSocket(): never {
        throw new DOMException('WebSockets are disabled during SEO audits.', 'SecurityError');
      };
      Object.defineProperty(window, 'WebSocket', {
        value: BlockedWebSocket,
        writable: false,
        configurable: false,
      });
    });

    const response = await page.goto(validatedUrl, {
      waitUntil: 'networkidle',
      timeout: timeoutMs,
    });

    const html = await page.content();
    const maxBytes = env.FETCH_MAX_BYTES;
    if (Buffer.byteLength(html, 'utf8') > maxBytes) {
      throw new Error(`Rendered HTML exceeded maximum allowed size of ${maxBytes} bytes.`);
    }

    const rawHeaders = response ? await response.allHeaders() : {};
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawHeaders)) {
      headers[k.toLowerCase()] = v;
    }

    return {
      url: page.url(),
      status: response?.status() ?? 0,
      html,
      responseTimeMs: Date.now() - startedAt,
      headers,
    };
  } finally {
    await browser.close().catch(() => undefined);
    await proxy.close().catch(() => undefined);
  }
}
