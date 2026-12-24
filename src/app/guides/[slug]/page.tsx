import { ArrowRight } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { JsonLd } from '@/components/JsonLd';
import { getGuideBySlug, SEO_GUIDES } from '@/lib/seo/guidesCatalog';
import {
  buildArticleJsonLd,
  buildBreadcrumbJsonLd,
  buildPageMetadata,
} from '@/lib/seo/siteConfig';
import { getToolBySlug } from '@/lib/seo/toolsCatalog';

export function generateStaticParams() {
  return SEO_GUIDES.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) {
    return buildPageMetadata({
      title: 'Guide Not Found | SEO Doctor',
      description: 'The requested SEO guide could not be found.',
      path: `/guides/${slug}`,
      noIndex: true,
    });
  }
  return buildPageMetadata({
    title: guide.seoTitle,
    description: guide.metaDescription,
    path: `/guides/${guide.slug}`,
    type: 'article',
    publishedTime: guide.datePublished,
    modifiedTime: guide.dateModified,
  });
}

export default async function GuideArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = getGuideBySlug(slug);
  if (!guide) notFound();

  const relatedTools = guide.relatedToolSlugs
    .map((s) => getToolBySlug(s))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  const relatedGuides = guide.relatedGuideSlugs
    .map((s) => getGuideBySlug(s))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));

  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'SEO Guides', path: '/guides' },
    { name: guide.title, path: `/guides/${guide.slug}` },
  ];

  return (
    <article className="py-10 sm:py-14">
      <JsonLd
        data={[
          buildArticleJsonLd({
            headline: guide.title,
            description: guide.metaDescription,
            path: `/guides/${guide.slug}`,
            datePublished: guide.datePublished,
            dateModified: guide.dateModified,
          }),
          buildBreadcrumbJsonLd(breadcrumbs),
        ]}
      />

      <Breadcrumbs items={breadcrumbs} />

      <div className="grid gap-10 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <header className="border-b border-[#D8D8D0] pb-6">
            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] uppercase tracking-widest text-[#FF3E00]">
              <span>{guide.category}</span>
              <span className="text-[#767670]">·</span>
              <span className="text-[#5A5A55]">{guide.readingTime}</span>
              <span className="text-[#767670]">·</span>
              <time dateTime={guide.dateModified} className="text-[#5A5A55]">
                Updated {guide.dateModified}
              </time>
            </div>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-4xl">
              {guide.title}
            </h1>
            <p className="mt-3 text-base leading-relaxed text-[#5A5A55]">{guide.excerpt}</p>
          </header>

          <div className="mt-8 space-y-8">
            {guide.sections.map((section) => (
              <section key={section.heading} className="space-y-3">
                <h2 className="text-xl font-bold tracking-tight text-[#0A0A0A]">
                  {section.heading}
                </h2>
                {section.paragraphs.map((p, idx) => (
                  <p key={idx} className="text-sm leading-7 text-[#5A5A55] sm:text-base">
                    {p}
                  </p>
                ))}
                {section.bullets && (
                  <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#0A0A0A]">
                    {section.bullets.map((b, idx) => (
                      <li key={idx}>{b}</li>
                    ))}
                  </ul>
                )}
                {section.code && (
                  <pre className="overflow-x-auto border border-[#282828] bg-[#0A0A0A] p-4 font-mono text-xs leading-relaxed text-[#F5F5F2]">
                    <code>{section.code}</code>
                  </pre>
                )}
              </section>
            ))}
          </div>

          <div className="mt-10 border border-[#D8D8D0] bg-white p-6">
            <h2 className="text-base font-bold text-[#0A0A0A]">Run this check on your site</h2>
            <p className="mt-1.5 text-sm text-[#5A5A55]">
              Audit a public URL directly with SEO Doctor’s fixed-weight diagnostic checks and
              actionable evidence. Technical improvements support crawlability and user experience,
              with no guaranteed search rankings.
            </p>
            <Link
              href="/#audit-form"
              className="mt-4 inline-flex items-center gap-2 bg-[#0A0A0A] px-5 py-2.5 font-mono text-xs font-medium uppercase tracking-widest text-white transition-colors hover:bg-[#FF3E00] motion-reduce:transition-none"
            >
              Start free audit <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        <aside className="space-y-6 lg:col-span-4">
          <div className="border border-[#D8D8D0] bg-white p-5">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              Related Tools
            </h2>
            <ul className="mt-3 space-y-2">
              {relatedTools.map((tool) => (
                <li key={tool.slug}>
                  <Link
                    href={`/tools/${tool.slug}`}
                    className="flex items-center justify-between border border-[#E8E8E0] bg-[#F5F5F2] px-3 py-2.5 text-xs font-semibold text-[#0A0A0A] transition-colors hover:border-[#0A0A0A] hover:text-[#FF3E00] motion-reduce:transition-none"
                  >
                    <span>{tool.name}</span>
                    <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="border border-[#D8D8D0] bg-white p-5">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-widest text-[#0A0A0A]">
              More Guides
            </h2>
            <ul className="mt-3 space-y-2">
              {relatedGuides.map((rel) => (
                <li key={rel.slug}>
                  <Link
                    href={`/guides/${rel.slug}`}
                    className="block border border-[#E8E8E0] bg-[#F5F5F2] px-3 py-2.5 text-xs font-semibold text-[#0A0A0A] transition-colors hover:border-[#0A0A0A] hover:text-[#FF3E00] motion-reduce:transition-none"
                  >
                    {rel.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </article>
  );
}
