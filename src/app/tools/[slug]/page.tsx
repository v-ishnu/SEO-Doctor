import { ArrowRight, BookOpen, CheckCircle2, ChevronDown } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { JsonLd } from '@/components/JsonLd';
import { ToolRunnerClient } from '@/components/ToolRunnerClient';
import { CHECK_METADATA } from '@/lib/checks/metadata';
import { getGuideBySlug } from '@/lib/seo/guidesCatalog';
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildPageMetadata,
  buildSoftwareApplicationJsonLd,
  buildWebPageJsonLd,
} from '@/lib/seo/siteConfig';
import { getToolBySlug, SEO_TOOLS, TOOL_CATEGORIES } from '@/lib/seo/toolsCatalog';
import { isInteractiveToolSlug } from '@/lib/services/toolRunner';

export function generateStaticParams() {
  return SEO_TOOLS.map((tool) => ({ slug: tool.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const tool = getToolBySlug(slug);
  if (!tool) {
    return buildPageMetadata({
      title: 'Tool Not Found | SEO Doctor',
      description: 'The requested SEO tool page could not be found.',
      path: `/tools/${slug}`,
      noIndex: true,
    });
  }
  return buildPageMetadata({
    title: tool.seoTitle,
    description: tool.metaDescription,
    path: `/tools/${tool.slug}`,
  });
}

export default async function ToolLandingPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tool = getToolBySlug(slug);
  if (!tool) notFound();

  const category = TOOL_CATEGORIES.find((c) => c.id === tool.category);
  const relatedTools = tool.relatedToolSlugs
    .map((s) => getToolBySlug(s))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  const relatedGuides = tool.relatedGuideSlugs
    .map((s) => getGuideBySlug(s))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));
  const includedChecks = tool.checkIds
    .map((id) => CHECK_METADATA[id])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'SEO Tools', path: '/tools' },
    { name: tool.name, path: `/tools/${tool.slug}` },
  ];

  const jsonLd = [
    buildWebPageJsonLd({
      name: tool.h1,
      description: tool.metaDescription,
      path: `/tools/${tool.slug}`,
    }),
    buildSoftwareApplicationJsonLd({
      name: tool.name,
      description: tool.metaDescription,
      path: `/tools/${tool.slug}`,
    }),
    buildBreadcrumbJsonLd(breadcrumbs),
    ...(tool.faqs.length > 0 ? [buildFaqJsonLd(tool.faqs)] : []),
  ];

  return (
    <article className="py-10 sm:py-14">
      <JsonLd data={jsonLd} />

      <Breadcrumbs items={breadcrumbs} />

      <header className="border-b border-[#D8D8D0] pb-10">
        <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
          {category?.label ?? 'SEO Tool'} {'//'} SEO Doctor
        </p>
        <h1 className="mt-2 max-w-4xl text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-5xl">
          {tool.h1}
        </h1>
        <p className="mt-4 max-w-3xl text-base leading-relaxed text-[#5A5A55] sm:text-lg">
          {tool.intro}
        </p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link
            href="/#audit-form"
            className="inline-flex items-center gap-2 bg-[#0A0A0A] px-5 py-3 font-mono text-xs font-medium uppercase tracking-widest text-white transition-colors hover:bg-[#FF3E00] motion-reduce:transition-none"
          >
            Run {tool.shortName} Audit <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
          <Link
            href="/tools"
            className="inline-flex items-center border border-[#0A0A0A] bg-white px-5 py-3 font-mono text-xs font-medium uppercase tracking-widest text-[#0A0A0A] transition-colors hover:bg-[#0A0A0A] hover:text-white motion-reduce:transition-none"
          >
            All SEO Tools
          </Link>
        </div>
        <p className="mt-3 font-mono text-[11px] text-[#767670]">
          Respects robots.txt · Public http/https URLs only · No search ranking guarantees
        </p>
      </header>

      {isInteractiveToolSlug(tool.slug) && (
        <ToolRunnerClient
          toolSlug={tool.slug}
          toolName={tool.name}
          requiresSignIn={tool.slug === 'core-web-vitals-checker'}
          limitNote={
            tool.slug === 'core-web-vitals-checker'
              ? 'Signed-in users only · Reuses the account vitals rate limit (30/hour) · CrUX field vs. PSI lab separated.'
              : tool.slug === 'broken-link-checker'
                ? 'Guests: up to 10 links per check (10 checks/hr) · Signed-in: up to 25 links (25 checks/hr) · 0 monthly scan quota used.'
                : tool.slug === 'robots-txt-and-sitemap-checker'
                  ? 'Directly inspects /robots.txt and XML sitemap (never fetches page HTML) · 30/hr guest, 60/hr signed-in · 0 monthly scan quota used.'
                  : 'Single-URL check · Respects robots.txt · 30/hr guest, 60/hr signed-in · 0 monthly scan quota used.'
          }
        />
      )}

      {/* How it works & steps */}
      <div className="mt-10 grid gap-6 lg:grid-cols-12">
        <section className="border border-[#D8D8D0] bg-white p-6 lg:col-span-7">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            How It Works
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#5A5A55]">{tool.howItWorks}</p>

          <h2 className="mt-8 font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Step-by-Step Usage
          </h2>
          <ol className="mt-3 space-y-2.5 text-sm text-[#0A0A0A]">
            {tool.steps.map((step, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center bg-[#0A0A0A] font-mono text-[10px] font-bold text-white">
                  {idx + 1}
                </span>
                <span className="leading-relaxed text-[#5A5A55]">{step}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="border border-[#D8D8D0] bg-white p-6 lg:col-span-5">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Metrics &amp; Results Explained
          </h2>
          <div className="mt-4 space-y-4">
            {tool.metrics.map((metric) => (
              <div key={metric.label} className="border border-[#E8E8E0] bg-[#F5F5F2] p-3.5">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#0A0A0A]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#008A40]" aria-hidden="true" />
                  {metric.label}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#5A5A55]">{metric.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Included automated checks */}
      {includedChecks.length > 0 && (
        <section className="mt-10 border border-[#D8D8D0] bg-white p-6">
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Checks Included ({includedChecks.length})
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {includedChecks.map((check) => (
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
        </section>
      )}

      {/* Practical example */}
      <section className="mt-10 border border-[#282828] bg-[#0A0A0A] p-6 text-[#F5F5F2]">
        <p className="font-mono text-[10px] uppercase tracking-widest text-[#FF3E00]">
          Practical Example
        </p>
        <h2 className="mt-1 text-xl font-bold text-white">{tool.example.title}</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="border border-[#282828] bg-[#141414] p-4">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#FF5F56]">
              Before
            </div>
            <p className="mt-2 font-mono text-xs leading-relaxed text-[#F5F5F2]">
              {tool.example.before}
            </p>
          </div>
          <div className="border border-[#282828] bg-[#141414] p-4">
            <div className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#00D664]">
              After
            </div>
            <p className="mt-2 font-mono text-xs leading-relaxed text-[#F5F5F2]">
              {tool.example.after}
            </p>
          </div>
        </div>
        <p className="mt-4 text-xs text-[#8A8A82]">{tool.example.note}</p>
      </section>

      {/* FAQs */}
      {tool.faqs.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-4 text-2xl font-bold tracking-tight text-[#0A0A0A]">
            Frequently Asked Questions
          </h2>
          <div className="divide-y divide-[#D8D8D0] border border-[#D8D8D0] bg-white">
            {tool.faqs.map((faq, idx) => (
              <details key={idx} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-1 text-sm font-semibold text-[#0A0A0A] group-hover:text-[#FF3E00]">
                  <span>{faq.q}</span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[#5A5A55] transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
                    aria-hidden="true"
                  />
                </summary>
                <p className="mt-2.5 max-w-3xl text-sm leading-relaxed text-[#5A5A55]">{faq.a}</p>
              </details>
            ))}
          </div>
        </section>
      )}

      {/* Related tools & guides */}
      <div className="mt-12 grid gap-8 border-t border-[#D8D8D0] pt-10 md:grid-cols-2">
        <section>
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Related Tools
          </h2>
          <div className="mt-4 space-y-3">
            {relatedTools.map((rel) => (
              <Link
                key={rel.slug}
                href={`/tools/${rel.slug}`}
                className="flex items-center justify-between border border-[#D8D8D0] bg-white p-4 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
              >
                <div>
                  <div className="text-sm font-bold text-[#0A0A0A]">{rel.name}</div>
                  <div className="mt-0.5 text-xs text-[#5A5A55]">{rel.primaryKeyword}</div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#FF3E00]" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>

        <section>
          <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
            Related Technical Guides
          </h2>
          <div className="mt-4 space-y-3">
            {relatedGuides.map((guide) => (
              <Link
                key={guide.slug}
                href={`/guides/${guide.slug}`}
                className="flex items-center justify-between border border-[#D8D8D0] bg-white p-4 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
              >
                <div className="flex items-start gap-2.5">
                  <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[#5A5A55]" aria-hidden="true" />
                  <div>
                    <div className="text-sm font-bold text-[#0A0A0A]">{guide.title}</div>
                    <div className="mt-0.5 font-mono text-[10px] uppercase tracking-wider text-[#767670]">
                      {guide.readingTime}
                    </div>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-[#FF3E00]" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>
      </div>
    </article>
  );
}
