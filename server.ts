import http from 'node:http';
import { parse } from 'node:url';
import next from 'next';
import { isRateLimitDisabled } from './src/lib/env';
import {
  applyCanonicalAuthHeaders,
  parseCanonicalAuthOrigin,
} from './src/lib/security/authOrigin';
import {
  applyVerifiedPeerHeaders,
  getOrCreateInternalPeerSecret,
} from './src/lib/security/peerHeaders';

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME?.trim() || '127.0.0.1';
const parsedPort = Number(process.env.PORT ?? '3000');
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;

// Ensure the internal HMAC secret exists before Next.js prepares route handlers.
const peerSecret = getOrCreateInternalPeerSecret();

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

async function main(): Promise<void> {
  // Load .env before inspecting AUTH_URL and rate-limit flags.
  await app.prepare();

  const authOrigin = parseCanonicalAuthOrigin(process.env.AUTH_URL);
  if (authOrigin) {
    console.log(`> Auth.js canonical origin: ${authOrigin.origin} (ignoring client Host / X-Forwarded-* headers)`);
  } else {
    console.warn('> [auth] AUTH_URL is unset or invalid; set AUTH_URL in .env for canonical OAuth redirect URIs.');
  }

  // Log clearly at startup if scan rate limiting is disabled (or ignored outside explicit development).
  isRateLimitDisabled(process.env, { alwaysLog: true });

  const server = http.createServer((req, res) => {
    // Strip any client-supplied internal peer headers and inject the real TCP
    // socket remoteAddress signed with our in-process HMAC secret.
    applyVerifiedPeerHeaders(req, peerSecret);

    // Never trust client-supplied Host / X-Forwarded-Host / X-Forwarded-Proto
    // headers for Auth.js; build canonical auth URLs strictly from AUTH_URL.
    applyCanonicalAuthHeaders(req, authOrigin);

    const parsedUrl = parse(req.url ?? '/', true);
    void handle(req, res, parsedUrl);
  });

  server.listen(port, hostname, () => {
    console.log(
      `> SEO Doctor ready on http://${hostname}:${port} (${dev ? 'development' : 'production'}, verified peer IP enabled)`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`> Received ${signal}, shutting down HTTP server...`);
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('Failed to start SEO Doctor server:', error);
  process.exit(1);
});
