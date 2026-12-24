import { ChevronDown } from 'lucide-react';

interface FaqItem {
  num: string;
  q: string;
  a: string;
}

export function LandingFaq({ btcpayNetwork }: { btcpayNetwork: string }) {
  const items: FaqItem[] = [
    {
      num: '01',
      q: 'Does fixing these issues guarantee higher Google rankings?',
      a: 'No. SEO Doctor reports technical diagnostics and widely accepted on-page best practices. Search engines control ranking algorithms, so no audit tool can guarantee rankings or traffic.',
    },
    {
      num: '02',
      q: 'What can guests run versus signed-in accounts?',
      a: 'Guests can run single-page audits (rate limited by verified IP). Signing in with Google unlocks multi-page sitemap crawls, Chosen URLs scans, scan history, revocable view-only share links, on-demand Core Web Vitals on crawled pages, and on-demand AI fix suggestions.',
    },
    {
      num: '03',
      q: 'How are partial and "not checked" results scored?',
      a: 'Each check keeps a fixed severity weight whether it passes or fails. Checks that could not run—such as HTTP 403, 429, 5xx, timeouts, or skipped JS shells—are marked "not checked" and excluded from the denominator so they never lower your score. Scans stopped by a plan page limit or URL trap are labeled partial with the exact number of unchecked pages.',
    },
    {
      num: '04',
      q: 'Why are CrUX and PageSpeed Insights shown separately?',
      a: 'CrUX provides real-user field metrics (LCP, INP, CLS). PageSpeed Insights provides synthetic lab metrics (LCP, CLS, TBT, performance score). TBT is a lab proxy and is never presented as INP. If no real-user field data exists for a URL, SEO Doctor says so explicitly.',
    },
    {
      num: '05',
      q: 'Are real payments accepted right now?',
      a: `No. Bitcoin checkout via BTCPay Server is currently restricted to ${btcpayNetwork.toUpperCase()} mode only (mainnet is blocked in config). Pro and Agency are designed as prepaid 30-day or 1-year passes with no auto-renewal, and no wallet private keys or seed phrases are stored on the app server.`,
    },
    {
      num: '06',
      q: 'How does SEO Doctor protect against SSRF and abuse when crawling?',
      a: 'Only public http/https URLs are accepted. Private, loopback, link-local, and cloud metadata IPs are blocked across every redirect hop and through Playwright’s local IP-pinning egress proxy. Crawls respect robots.txt, apply per-host delays and concurrency limits via Redis, detect endless URL traps, and allow owners to cancel anytime.',
    },
  ];

  return (
    <div className="divide-y divide-[#D8D8D0] border border-[#D8D8D0] bg-white">
      {items.map((item) => (
        <details key={item.num} className="group px-5 py-4 sm:px-6">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-1 text-left transition-colors hover:text-[#FF3E00] motion-reduce:transition-none">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-xs font-semibold text-[#767670]">{item.num}</span>
              <span className="font-sans text-sm font-semibold text-[#0A0A0A] group-hover:text-[#FF3E00] sm:text-base">
                {item.q}
              </span>
            </div>
            <ChevronDown
              className="h-4 w-4 shrink-0 text-[#5A5A55] transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <p className="mt-3 max-w-3xl pl-7 font-sans text-sm leading-relaxed text-[#5A5A55]">
            {item.a}
          </p>
        </details>
      ))}
    </div>
  );
}
