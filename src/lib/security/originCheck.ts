/**
 * CSRF protection for cookie-authenticated POST and DELETE endpoints.
 * Requires the browser-sent `Origin` header to match either `AUTH_URL` or the
 * request's own host/origin. Missing or mismatched Origin headers are rejected.
 */
export function isSameOriginRequest(
  request: Request,
  options: { authUrl?: string } = {}
): { allowed: boolean; reason: string | null } {
  const method = request.method.toUpperCase();
  if (method !== 'POST' && method !== 'DELETE' && method !== 'PUT' && method !== 'PATCH') {
    return { allowed: true, reason: null };
  }

  const originHeader = request.headers.get('origin')?.trim();
  if (!originHeader || originHeader === 'null') {
    return { allowed: false, reason: 'Missing Origin header on cookie-authenticated request.' };
  }

  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return { allowed: false, reason: 'Malformed Origin header.' };
  }

  const allowedOrigins = new Set<string>();
  const configuredAuthUrl = (options.authUrl ?? process.env.AUTH_URL)?.trim();
  if (configuredAuthUrl) {
    try {
      allowedOrigins.add(new URL(configuredAuthUrl).origin.toLowerCase());
    } catch {
      // Ignore invalid AUTH_URL
    }
  }

  try {
    const reqUrl = new URL(request.url);
    allowedOrigins.add(reqUrl.origin.toLowerCase());
  } catch {
    // ignore
  }

  const hostHeader = request.headers.get('host')?.trim();
  if (hostHeader) {
    const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    if (proto === 'http' || proto === 'https') {
      allowedOrigins.add(`${proto}://${hostHeader}`.toLowerCase());
    } else {
      allowedOrigins.add(`http://${hostHeader}`.toLowerCase());
      allowedOrigins.add(`https://${hostHeader}`.toLowerCase());
    }
  }

  if (allowedOrigins.has(originUrl.origin.toLowerCase())) {
    return { allowed: true, reason: null };
  }

  return {
    allowed: false,
    reason: `Cross-origin request blocked (Origin "${originUrl.origin}" does not match allowed origin).`,
  };
}
