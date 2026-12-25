import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { JsonLd } from '@/components/JsonLd';
import { SEO_GUIDES } from '@/lib/seo/guidesCatalog';
import {
  buildBreadcrumbJsonLd,
  buildPageMetadata,
  buildWebPageJsonLd,
} from '@/lib/seo/siteConfig';
import {
  getInteractiveTools,
  getToolsByCategory,
  TOOL_CATEGORIES,
} from '@/lib/seo/toolsCatalog';

export const metadata = buildPageMetadata({
  title: 'Free Online SEO Tools Directory | SEO Doctor',
  description:
    'Explore all technical SEO diagnostic tools in SEO Doctor: Website SEO Checker, Meta Tag Analyzer, Broken Link Checker, XML Sitemap Checker, robots.txt Tester, Structured Data, Headings & Alt Text, Mobile Viewport, and Core Web Vitals.',
  path: '/tools',
});

export default function ToolsDirectoryPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'SEO Tools', path: '/tools' },
  ];

  return (
    <div className="py-10 sm:py-14">
      <JsonLd
        data={[
          buildWebPageJsonLd({
            name: 'Free Online SEO Tools Directory',
            description: metadata.description ?? '',
            path: '/tools',
          }),
          buildBreadcrumbJsonLd(breadcrumbs),
        ]}
      />

      <Breadcrumbs items={breadcrumbs} />

      <header className="max-w-3xl border-b border-[#D8D8D0] pb-8">
        <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
          Directory // Real Diagnostic Modules
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-5xl">
          Online SEO Tools
        </h1>
        <p className="mt-3 text-base leading-relaxed text-[#5A5A55]">
          Every tool below maps directly to real automated checks running inside SEO Doctor. Start
          with any single public URL as a guest, or sign in with Google for full XML sitemap
          crawls and CSV exports.
        </p>
        <div className="mt-6">
          <Link
            href="/#audit-form"
            className="inline-flex items-center gap-2 bg-[#0A0A0A] px-5 py-3 font-mono text-xs font-medium uppercase tracking-widest text-white transition-colors hover:bg-[#FF3E00] motion-reduce:transition-none"
          >
            Run an audit now <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </header>

      <section aria-labelledby="interactive-tools-heading" className="mt-10">
        <div className="mb-5">
          <span className="font-mono text-[11px] uppercase tracking-widest text-[#FF3E00]">
            Live Checks {'//'} Run One Tool at a Time
          </span>
          <h2
            id="interactive-tools-heading"
            className="mt-1 text-2xl font-bold tracking-tight text-[#0A0A0A]"
          >
            10 Focused SEO Tools
          </h2>
          <p className="mt-1 text-sm text-[#5A5A55]">
            Each tool runs only its own check modules—never the full audit—with safe SSRF IP
            pinning, timeouts, and robots.txt respect.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Link
            href="/tools/content-seo-analyzer"
            className="group flex flex-col justify-between border-2 border-[#0A0A0A] bg-white p-5 transition-colors hover:border-[#FF3E00] motion-reduce:transition-none"
          >
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <span className="border border-[#FF3E00]/50 bg-[#FF3E00]/10 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-[#B82D00]">
                  Pro &amp; Agency Only
                </span>
                <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#5A5A55]">
                  Draft Text
                </span>
              </div>
              <h3 className="text-base font-bold tracking-tight text-[#0A0A0A] group-hover:text-[#FF3E00]">
                Content SEO Analyzer
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#5A5A55]">
                Analyze written content drafts without a URL for keyword placement, heading
                structure, readability, intent alignment, and prioritized improvement suggestions.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] group-hover:text-[#FF3E00]">
              Open analyzer <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </span>
          </Link>

          {getInteractiveTools().map((tool) => {
            const isVitals = tool.slug === 'core-web-vitals-checker';
            const isLinks = tool.slug === 'broken-link-checker';
            return (
              <Link
                key={tool.slug}
                href={`/tools/${tool.slug}`}
                className="group flex flex-col justify-between border-2 border-[#D8D8D0] bg-white p-5 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
              >
                <div>
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider ${
                        isVitals
                          ? 'border border-[#E5A50A]/60 bg-[#E5A50A]/15 text-[#7C4A03]'
                          : 'border border-[#008A40]/30 bg-[#00D664]/10 text-[#006B31]'
                      }`}
                    >
                      {isVitals ? 'Sign-in Required' : 'Guest & Signed-in'}
                    </span>
                    {isLinks && (
                      <span className="border border-[#D8D8D0] bg-[#F5F5F2] px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#5A5A55]">
                        10 links guest / 25 signed-in
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-bold tracking-tight text-[#0A0A0A] group-hover:text-[#FF3E00]">
                    {tool.name}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#5A5A55]">
                    {tool.metaDescription}
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] group-hover:text-[#FF3E00]">
                  Run tool <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="mt-14 space-y-12 border-t border-[#D8D8D0] pt-10">
        {TOOL_CATEGORIES.map((category, idx) => {
          const tools = getToolsByCategory(category.id);
          if (tools.length === 0) return null;
          return (
            <section key={category.id} aria-labelledby={`cat-${category.id}`}>
              <div className="mb-5">
                <span className="font-mono text-[11px] uppercase tracking-widest text-[#767670]">
                  0{idx + 1} {'//'} Category
                </span>
                <h2
                  id={`cat-${category.id}`}
                  className="mt-1 text-2xl font-bold tracking-tight text-[#0A0A0A]"
                >
                  {category.label}
                </h2>
                <p className="mt-1 text-sm text-[#5A5A55]">{category.description}</p>
              </div>

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {tools.map((tool) => (
                  <Link
                    key={tool.slug}
                    href={`/tools/${tool.slug}`}
                    className="group flex flex-col justify-between border border-[#D8D8D0] bg-white p-5 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
                  >
                    <div>
                      <h3 className="text-base font-bold tracking-tight text-[#0A0A0A] group-hover:text-[#FF3E00]">
                        {tool.name}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-[#5A5A55]">
                        {tool.metaDescription}
                      </p>
                    </div>
                    <span className="mt-4 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] group-hover:text-[#FF3E00]">
                      Open tool guide <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <section className="mt-16 border-t border-[#D8D8D0] pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
              Supporting Guides
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-[#0A0A0A]">
              Learn how to fix technical SEO issues
            </h2>
          </div>
          <Link
            href="/guides"
            className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0A0A0A] underline decoration-[#D8D8D0] underline-offset-4 hover:text-[#FF3E00] hover:decoration-[#FF3E00]"
          >
            View all guides →
          </Link>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {SEO_GUIDES.slice(0, 3).map((guide) => (
            <Link
              key={guide.slug}
              href={`/guides/${guide.slug}`}
              className="border border-[#D8D8D0] bg-white p-5 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
            >
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                {guide.category} · {guide.readingTime}
              </span>
              <h3 className="mt-2 text-sm font-bold text-[#0A0A0A]">{guide.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#5A5A55]">{guide.excerpt}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
