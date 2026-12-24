import {
  ArrowRight,
  Check,
  Database,
  FileSpreadsheet,
  Gauge,
  Link2,
  ListChecks,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { JsonLd } from '@/components/JsonLd';
import { LandingFaq } from '@/components/LandingFaq';
import { UrlAuditForm } from '@/components/UrlAuditForm';
import { getSessionUser } from '@/lib/auth';
import { CHECK_METADATA } from '@/lib/checks/metadata';
import { connectToDatabase } from '@/lib/db/mongoose';
import { getEnv } from '@/lib/env';
import { getAllPassOffers, getPlanLimits } from '@/lib/plans';
import { SEO_GUIDES } from '@/lib/seo/guidesCatalog';
import {
  buildOrganizationJsonLd,
  buildPageMetadata,
  buildSoftwareApplicationJsonLd,
  buildWebPageJsonLd,
  buildWebSiteJsonLd,
  SITE_DEFAULT_DESCRIPTION,
  SITE_DEFAULT_TITLE,
  SITE_NAME,
} from '@/lib/seo/siteConfig';
import { SEO_TOOLS } from '@/lib/seo/toolsCatalog';
import { resolveUserQuotaContext } from '@/lib/services/quotaAllocations';
import { getUserUsageSummary, type UsageSummary } from '@/lib/services/usageQuota';

export const dynamic = 'force-dynamic';

export const metadata = buildPageMetadata({
  title: SITE_DEFAULT_TITLE,
  description: SITE_DEFAULT_DESCRIPTION,
  path: '/',
});

export default async function HomePage() {
  const env = getEnv();
  const checks = Object.values(CHECK_METADATA);
  const btcpayNetwork = env.BTCPAY_NETWORK.toUpperCase();

  const freeLimits = getPlanLimits('free', env);
  const proLimits = getPlanLimits('pro', env);
  const agencyLimits = getPlanLimits('agency', env);
  const offers = getAllPassOffers(env);

  const pro30 = offers.find((o) => o.plan === 'pro' && o.duration === '30d')!;
  const pro1y = offers.find((o) => o.plan === 'pro' && o.duration === '1y')!;
  const agency30 = offers.find((o) => o.plan === 'agency' && o.duration === '30d')!;
  const agency1y = offers.find((o) => o.plan === 'agency' && o.duration === '1y')!;

  const user = await getSessionUser();
  let usage: UsageSummary | null = null;
  if (user) {
    try {
      await connectToDatabase();
      const quotaContext = await resolveUserQuotaContext(user.id);
      usage = await getUserUsageSummary({
        userId: user.id,
        plan: quotaContext.plan,
        quotaContext,
      });
    } catch {
      usage = null;
    }
  }

  const steps = [
    {
      num: '01',
      title: 'Submit a URL or sitemap',
      body: 'Run a single-page audit as a guest, or sign in with Google to scan all sitemap URLs, Chosen URLs, or follow internal links.',
    },
    {
      num: '02',
      title: 'Polite, batched crawling',
      body: 'Worker batches respect robots.txt, per-host Redis delays, SSRF IP pinning, and URL-trap detection—resuming cleanly after restarts.',
    },
    {
      num: '03',
      title: 'Prioritized evidence & fixes',
      body: 'Review fixed-weight severity scores, grouped issues with WordPress, Next.js, and HTML fix guides, and CSV exports for your records.',
    },
  ];

  const features = [
    {
      icon: ListChecks,
      title: '15 Modular SEO Checks',
      body: 'Fixed severity weights whether a check passes or fails. Checks that could not run stay "not checked" and are excluded from scoring.',
    },
    {
      icon: Gauge,
      title: 'CrUX Field vs. PSI Lab',
      body: 'Real-user LCP, INP, and CLS come strictly from CrUX. Synthetic LCP, CLS, TBT, and score come from PageSpeed Insights—never mixing TBT with INP.',
    },
    {
      icon: Database,
      title: 'Persistent Batched Queue',
      body: 'Large sitemap crawls stream into MongoDB in batches so memory stays flat, progress shows checked vs. found with ETA, and owners can cancel anytime.',
    },
    {
      icon: ShieldCheck,
      title: 'IP-Pinned SSRF Protection',
      body: 'Blocks private, loopback, link-local, and cloud metadata IPs across redirects and Playwright’s local authenticated egress proxy.',
    },
    {
      icon: Wrench,
      title: 'Static Fix Guides + Optional AI',
      body: 'Every grouped issue includes fixed-text steps for WordPress, Next.js, and plain HTML. Owners can trigger optional Gemini suggestions per issue on demand.',
    },
    {
      icon: Link2,
      title: 'Revocable View-Only Sharing',
      body: 'User-owned reports are private by default. Generate, rotate, or revoke view-only share links anytime with Referrer-Policy: no-referrer.',
    },
    {
      icon: FileSpreadsheet,
      title: 'Formula-Safe CSV Exports',
      body: 'Export crawled pages, grouped issues, and personal payment records to CSV neutralized against spreadsheet formula injection.',
    },
    {
      icon: Sparkles,
      title: 'Prepaid Bitcoin Billing',
      body: `BTCPay Server invoices only (${btcpayNetwork} mode). Verified HMAC webhooks re-fetch invoice status directly before activating. No real payments yet.`,
    },
  ];

  return (
    <div>
      <JsonLd
        data={[
          buildOrganizationJsonLd(),
          buildWebSiteJsonLd(),
          buildWebPageJsonLd({
            name: SITE_DEFAULT_TITLE,
            description: SITE_DEFAULT_DESCRIPTION,
            path: '/',
          }),
          buildSoftwareApplicationJsonLd({
            name: SITE_NAME,
            description: SITE_DEFAULT_DESCRIPTION,
            path: '/',
          }),
        ]}
      />

      {/* Hero — 12-column asymmetric split */}
      <section className="relative overflow-hidden border-b border-[#D8D8D0] py-14 md:py-20">
        <div className="grid grid-cols-1 items-start gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="flex flex-col justify-between lg:col-span-7">
            <div className="mb-5 inline-flex items-center gap-2">
              <span className="h-1.5 w-1.5 bg-[#FF3E00]" aria-hidden="true" />
              <span className="font-mono text-xs uppercase tracking-widest text-[#5A5A55]">
                SEO Tools Platform // Public HTTP &amp; HTTPS
              </span>
            </div>

            <h1 className="mb-5 text-4xl font-bold leading-[1.08] tracking-tight text-[#0A0A0A] sm:text-5xl md:text-6xl">
              Free Technical SEO Audit &amp; Online SEO Tools
            </h1>

            <p className="mb-8 max-w-2xl text-lg font-normal leading-relaxed text-[#5A5A55] md:text-xl">
              Audit single URLs or full XML sitemaps for crawlability, meta tags, structured data,
              mobile viewport, and broken links—with strict separation between CrUX field data and
              PageSpeed lab metrics.
            </p>

            <div id="audit-form" className="scroll-mt-24 border-t border-[#E8E8E0] pt-6">
              <UrlAuditForm isSignedIn={Boolean(user)} usage={usage} />
              <p className="mt-3 font-mono text-[11px] text-[#5A5A55]">
                Respects robots.txt · Public http/https only · No search ranking promises
              </p>
            </div>

            <div className="mt-8 grid grid-cols-3 gap-4 border-t border-[#D8D8D0] pt-4 font-mono text-xs text-[#5A5A55]">
              <div>
                <span className="block text-sm font-bold text-[#0A0A0A]">15 CHECKS</span>
                <span className="text-[#767670]">Fixed weights</span>
              </div>
              <div>
                <span className="block text-sm font-bold text-[#0A0A0A]">IP-PINNED</span>
                <span className="text-[#767670]">SSRF egress proxy</span>
              </div>
              <div>
                <span className="block text-sm font-bold text-[#0A0A0A]">BATCHED</span>
                <span className="text-[#767670]">Resumable queue</span>
              </div>
            </div>
          </div>

          {/* Dark terminal diagnostic pipeline panel */}
          <div className="w-full lg:col-span-5">
            <div className="relative border border-[#282828] bg-[#0A0A0A] p-6 font-mono text-[#F5F5F2] shadow-2xl">
              <div className="mb-5 flex items-center justify-between border-b border-[#282828] pb-4">
                <div className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#FF5F56]" />
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#FFBD2E]" />
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#27C93F]" />
                  <span className="ml-2 text-xs tracking-wider text-[#8A8A82]">
                    seo-doctor // pipeline
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="status-beacon h-1.5 w-1.5 rounded-full bg-[#00D664]" />
                  <span className="text-[10px] uppercase tracking-wider text-[#00D664]">
                    Ready
                  </span>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-[#282828] pb-2">
                  <span className="text-[#8A8A82]">01. URL VALIDATION</span>
                  <span className="text-[#00D664]">PUBLIC IP ONLY</span>
                </div>
                <div className="flex items-center justify-between border-b border-[#282828] pb-2">
                  <span className="text-[#8A8A82]">02. ROBOTS &amp; SITEMAP</span>
                  <span className="text-[#F5F5F2]">INDEX STREAM</span>
                </div>
                <div className="flex items-center justify-between border-b border-[#282828] pb-2">
                  <span className="text-[#8A8A82]">03. QUEUE BATCHES</span>
                  <span className="text-[#F5F5F2]">MONGODB RESUME</span>
                </div>
                <div className="flex items-center justify-between border-b border-[#282828] pb-2">
                  <span className="text-[#8A8A82]">04. PAGE CHECKS</span>
                  <span className="text-[#F5F5F2]">15 MODULES</span>
                </div>
                <div className="flex items-center justify-between border-b border-[#282828] pb-2">
                  <span className="text-[#8A8A82]">05. WEB VITALS</span>
                  <span className="text-[#F5F5F2]">CRUX ≠ PSI LAB</span>
                </div>
                <div className="flex items-center justify-between pb-1">
                  <span className="text-[#8A8A82]">06. BILLING MODE</span>
                  <span className="text-[#E5A50A]">BTCPAY {btcpayNetwork}</span>
                </div>
              </div>

              <div className="mt-5 border-t border-[#282828] pt-4 text-[11px] leading-relaxed text-[#8A8A82]">
                <span className="text-[#FF3E00]">$</span> Checks returning 403 / 429 / 5xx /
                timeouts stay <span className="text-[#F5F5F2]">not_checked</span> and never lower
                your score.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 01 // Process */}
      <section id="how-it-works" className="scroll-mt-24 border-b border-[#D8D8D0] py-16 md:py-20">
        <div className="mb-10 max-w-2xl">
          <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
            01 // Process
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-4xl">
            From URL to prioritized fixes
          </h2>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[#D8D8D0] border border-[#D8D8D0] bg-white md:grid-cols-3 md:divide-x md:divide-y-0">
          {steps.map((step) => (
            <div key={step.num} className="p-6 sm:p-8">
              <span className="font-mono text-xs font-bold text-[#FF3E00]">STEP {step.num}</span>
              <h3 className="mt-3 text-lg font-bold tracking-tight text-[#0A0A0A]">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#5A5A55]">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 02 // SEO Tools Directory */}
      <section id="tools" className="scroll-mt-24 border-b border-[#D8D8D0] py-16 md:py-20">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
              02 // Online SEO Tools
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-4xl">
              Focused diagnostic tools for every audit layer
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5A5A55]">
              Explore guides and usage instructions for every real check running inside SEO Doctor.
            </p>
          </div>
          <Link
            href="/tools"
            className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-4 hover:text-[#FF3E00] hover:decoration-[#FF3E00]"
          >
            View tools directory →
          </Link>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SEO_TOOLS.map((tool) => (
            <Link
              key={tool.slug}
              href={`/tools/${tool.slug}`}
              className="group flex flex-col justify-between border border-[#D8D8D0] bg-white p-5 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
            >
              <div>
                <h3 className="text-sm font-bold tracking-tight text-[#0A0A0A] group-hover:text-[#FF3E00]">
                  {tool.name}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5A5A55]">
                  {tool.metaDescription}
                </p>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#0A0A0A] group-hover:text-[#FF3E00]">
                Explore tool <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* 03 // Capabilities */}
      <section id="features" className="scroll-mt-24 border-b border-[#D8D8D0] py-16 md:py-20">
        <div className="mb-10 max-w-2xl">
          <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
            03 // Capabilities
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-4xl">
            Built for accurate technical audits
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#5A5A55]">
            Every capability below runs directly in this application. Unchecked URLs are never
            assumed healthy.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="group border border-[#D8D8D0] bg-white p-5 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
              >
                <span className="inline-flex h-9 w-9 items-center justify-center border border-[#D8D8D0] bg-[#F5F5F2] text-[#0A0A0A] transition-colors group-hover:border-[#FF3E00] group-hover:text-[#FF3E00] motion-reduce:transition-none">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-sm font-bold tracking-tight text-[#0A0A0A]">
                  {feat.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5A5A55]">{feat.body}</p>
              </div>
            );
          })}
        </div>

        <details className="mt-6 border border-[#D8D8D0] bg-white p-5 sm:p-6">
          <summary className="cursor-pointer font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A] hover:text-[#FF3E00]">
            Inspect all 15 automated page-level SEO checks
          </summary>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {checks.map((check) => (
              <div key={check.id} className="border border-[#E8E8E0] bg-[#F5F5F2] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#0A0A0A]">{check.label}</span>
                  <span className="border border-[#D8D8D0] bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#5A5A55]">
                    {check.severity}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5A5A55]">
                  {check.description}
                </p>
              </div>
            ))}
          </div>
        </details>
      </section>

      {/* 04 // Pricing */}
      <section id="pricing" className="scroll-mt-24 border-b border-[#D8D8D0] py-16 md:py-20">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
              04 // Pricing
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-4xl">
              Prepaid passes, server-enforced limits
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#5A5A55]">
              Loaded live from server plan config. One-time prepaid Bitcoin passes via BTCPay
              Server—no auto-renewal.
            </p>
          </div>
          <span className="border border-[#E5A50A]/60 bg-[#E5A50A]/15 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-[#0A0A0A]">
            BTCPay {btcpayNetwork} mode
          </span>
        </div>

        <div className="mb-6 border border-[#E5A50A]/60 bg-[#E5A50A]/10 px-4 py-3 font-mono text-xs text-[#0A0A0A]">
          <strong>Real payments are not accepted yet.</strong> Checkout runs strictly on BTCPay
          Server {btcpayNetwork}; mainnet is blocked in config.
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Free */}
          <div className="flex flex-col justify-between border border-[#D8D8D0] bg-white p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-[#0A0A0A]">{freeLimits.label}</h3>
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#767670]">
                  Weekly scans
                </span>
              </div>
              <p className="mt-4 font-mono text-3xl font-bold tabular-nums text-[#0A0A0A]">₹0</p>
              <p className="mt-1 font-mono text-[11px] text-[#5A5A55]">
                Google sign-in for multi-page scans
              </p>

              <ul className="mt-6 space-y-2.5 text-sm text-[#5A5A55]">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0A0A0A]" aria-hidden="true" />
                  <span className="tabular-nums">
                    Up to <strong className="text-[#0A0A0A]">{freeLimits.maxPagesPerScan.toLocaleString()}</strong> pages / scan
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0A0A0A]" aria-hidden="true" />
                  <span className="tabular-nums">
                    <strong className="text-[#0A0A0A]">{freeLimits.siteScansLimit}</strong> site / Chosen URLs scans / week (Mon 00:00 UTC)
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0A0A0A]" aria-hidden="true" />
                  <span className="tabular-nums">
                    <strong className="text-[#0A0A0A]">{freeLimits.aiSuggestionsPerMonth}</strong> AI suggestions / month
                  </span>
                </li>
              </ul>
            </div>

            <Link
              href="/scans"
              className="mt-8 inline-flex w-full items-center justify-center border border-[#0A0A0A] px-4 py-3 font-mono text-xs font-medium uppercase tracking-wide text-[#0A0A0A] transition-colors hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
            >
              Get started free
            </Link>
          </div>

          {/* Pro */}
          <div className="flex flex-col justify-between border-2 border-[#0A0A0A] bg-white p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-[#0A0A0A]">{proLimits.label}</h3>
                <span className="border border-[#FF3E00]/40 bg-[#FF3E00]/5 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#FF3E00]">
                  Prepaid BTC
                </span>
              </div>
              <div className="mt-4 space-y-1 font-mono tabular-nums">
                <p className="text-3xl font-bold text-[#0A0A0A]">
                  ₹{pro30.amountInr.toLocaleString('en-IN')}{' '}
                  <span className="text-xs font-normal text-[#5A5A55]">/ 30 days</span>
                </p>
                <p className="text-xs text-[#5A5A55]">
                  or ₹{pro1y.amountInr.toLocaleString('en-IN')} / 1 year (365 days)
                </p>
              </div>
              <p className="mt-1 font-mono text-[11px] text-[#767670]">
                BTCPay {btcpayNetwork} · no auto-renewal
              </p>

              <ul className="mt-6 space-y-2.5 text-sm text-[#5A5A55]">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#FF3E00]" aria-hidden="true" />
                  <span className="tabular-nums">
                    Up to <strong className="text-[#0A0A0A]">{proLimits.maxPagesPerScan.toLocaleString()}</strong> pages / scan
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#FF3E00]" aria-hidden="true" />
                  <span className="tabular-nums">
                    <strong className="text-[#0A0A0A]">{proLimits.siteScansLimit}</strong> site / Chosen URLs scans / month
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#FF3E00]" aria-hidden="true" />
                  <span className="tabular-nums">
                    <strong className="text-[#0A0A0A]">{proLimits.aiSuggestionsPerMonth}</strong> AI suggestions / month
                  </span>
                </li>
              </ul>
            </div>

            <Link
              href="/billing"
              className="mt-8 inline-flex w-full items-center justify-center bg-[#0A0A0A] px-4 py-3 font-mono text-xs font-medium uppercase tracking-wide text-white transition-colors hover:bg-[#FF3E00] motion-reduce:transition-none"
            >
              View Pro pass ({btcpayNetwork}) →
            </Link>
          </div>

          {/* Agency */}
          <div className="flex flex-col justify-between border border-[#D8D8D0] bg-white p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-[#0A0A0A]">{agencyLimits.label}</h3>
                <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#5A5A55]">
                  Prepaid BTC
                </span>
              </div>
              <div className="mt-4 space-y-1 font-mono tabular-nums">
                <p className="text-3xl font-bold text-[#0A0A0A]">
                  ₹{agency30.amountInr.toLocaleString('en-IN')}{' '}
                  <span className="text-xs font-normal text-[#5A5A55]">/ 30 days</span>
                </p>
                <p className="text-xs text-[#5A5A55]">
                  or ₹{agency1y.amountInr.toLocaleString('en-IN')} / 1 year (365 days)
                </p>
              </div>
              <p className="mt-1 font-mono text-[11px] text-[#767670]">
                BTCPay {btcpayNetwork} · no auto-renewal
              </p>

              <ul className="mt-6 space-y-2.5 text-sm text-[#5A5A55]">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0A0A0A]" aria-hidden="true" />
                  <span className="tabular-nums">
                    Up to <strong className="text-[#0A0A0A]">{agencyLimits.maxPagesPerScan.toLocaleString()}</strong> pages / scan
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0A0A0A]" aria-hidden="true" />
                  <span className="tabular-nums">
                    <strong className="text-[#0A0A0A]">{agencyLimits.siteScansLimit}</strong> site / Chosen URLs scans / month
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#0A0A0A]" aria-hidden="true" />
                  <span className="tabular-nums">
                    <strong className="text-[#0A0A0A]">{agencyLimits.aiSuggestionsPerMonth}</strong> AI suggestions / month
                  </span>
                </li>
              </ul>
            </div>

            <Link
              href="/billing"
              className="mt-8 inline-flex w-full items-center justify-center border border-[#0A0A0A] px-4 py-3 font-mono text-xs font-medium uppercase tracking-wide text-[#0A0A0A] transition-colors hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
            >
              View Agency pass ({btcpayNetwork})
            </Link>
          </div>
        </div>
      </section>

      {/* 05 // Technical Guides */}
      <section id="guides" className="scroll-mt-24 border-b border-[#D8D8D0] py-16 md:py-20">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
              05 // Technical Guides
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-4xl">
              Practical checklists for website owners &amp; developers
            </h2>
          </div>
          <Link
            href="/guides"
            className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-4 hover:text-[#FF3E00] hover:decoration-[#FF3E00]"
          >
            View all guides →
          </Link>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {SEO_GUIDES.map((guide) => (
            <Link
              key={guide.slug}
              href={`/guides/${guide.slug}`}
              className="group border border-[#D8D8D0] bg-white p-5 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
            >
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                {guide.category} · {guide.readingTime}
              </span>
              <h3 className="mt-2 text-sm font-bold text-[#0A0A0A] group-hover:text-[#FF3E00]">
                {guide.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#5A5A55]">{guide.excerpt}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* 06 // FAQ */}
      <section id="faq" className="scroll-mt-24 py-16 md:py-20">
        <div className="mb-8 max-w-2xl">
          <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">06 // FAQ</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-4xl">
            Common questions
          </h2>
        </div>

        <LandingFaq btcpayNetwork={btcpayNetwork} />
      </section>
    </div>
  );
}
