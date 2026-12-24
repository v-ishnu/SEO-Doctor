'use client';

import { useState } from 'react';

interface CsrfResponse {
  csrfToken?: string;
}

interface SignOutResponse {
  url?: string;
}

function getSafeRedirectPath(rawUrl: string | undefined): string {
  if (!rawUrl) return '/';
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.origin === window.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
    }
  } catch {
    // Fall back to home on invalid redirect URL.
  }
  return '/';
}

/**
 * Signs out through Auth.js's CSRF-protected `/api/auth/signout` endpoint
 * (instead of a Server Action with `skipCSRFCheck`), then performs a full
 * navigation to `/` so the header, RSC cache, and client state refresh cleanly.
 */
export function SignOutButton({
  label = 'Sign out',
  busyLabel = 'Signing out…',
  className,
  icon,
  role,
  tabIndex,
  onStart,
}: {
  label?: string;
  busyLabel?: string;
  className?: string;
  icon?: React.ReactNode;
  role?: React.AriaRole;
  tabIndex?: number;
  onStart?: () => void;
} = {}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    onStart?.();

    try {
      const csrfRes = await fetch('/api/auth/csrf', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!csrfRes.ok) {
        throw new Error('Could not obtain CSRF token for sign-out.');
      }
      const csrfData = (await csrfRes.json()) as CsrfResponse;
      if (!csrfData.csrfToken) {
        throw new Error('Missing CSRF token for sign-out.');
      }

      const body = new URLSearchParams({
        csrfToken: csrfData.csrfToken,
        callbackUrl: '/',
      });

      const res = await fetch('/api/auth/signout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Auth-Return-Redirect': '1',
        },
        body,
      });

      if (!res.ok) {
        throw new Error('Sign-out failed. Please try again.');
      }

      let nextPath = '/';
      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as SignOutResponse;
        nextPath = getSafeRedirectPath(data.url);
      }

      // Full navigation guarantees RootLayout (AuthNav), cookies, and all
      // client caches reflect the signed-out state with no manual refresh.
      window.location.assign(nextPath);
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : 'Sign-out failed.');
    }
  }

  const defaultClassName =
    'border border-[#D8D8D0] bg-white px-3 py-2 font-mono text-xs font-medium uppercase tracking-wide text-[#0A0A0A] transition-colors duration-150 hover:border-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none';

  return (
    <div className={className ? 'w-full' : 'flex flex-col items-end'}>
      <form method="post" action="/api/auth/signout" onSubmit={handleSignOut}>
        <button
          type="submit"
          role={role}
          tabIndex={tabIndex}
          disabled={busy}
          className={className ?? defaultClassName}
        >
          {icon}
          {busy ? busyLabel : label}
        </button>
      </form>
      {error && (
        <span
          role="alert"
          className={
            className
              ? 'block px-4 pb-2.5 font-mono text-[10px] text-[#B82D00]'
              : 'mt-1 font-mono text-[10px] text-[#B82D00]'
          }
        >
          {error}
        </span>
      )}
    </div>
  );
}
