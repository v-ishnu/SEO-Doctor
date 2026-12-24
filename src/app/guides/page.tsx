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

export const metadata = buildPageMetadata({
  title: 'Technical SEO Guides & Audit Checklists | SEO Doctor',
  description:
    'Original, practical guides covering website SEO audits, meta tags, robots.txt, XML sitemaps, broken links, structured data, and Core Web Vitals (CrUX vs. PageSpeed lab).',
  path: '/guides',
});

export default function GuidesIndexPage() {
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'SEO Guides', path: '/guides' },
  ];

  return (
    <div className="py-10 sm:py-14">
      <JsonLd
        data={[
          buildWebPageJsonLd({
            name: 'Technical SEO Guides & Audit Checklists',
            description: metadata.description ?? '',
            path: '/guides',
          }),
          buildBreadcrumbJsonLd(breadcrumbs),
        ]}
      />

      <Breadcrumbs items={breadcrumbs} />

      <header className="max-w-3xl border-b border-[#D8D8D0] pb-8">
        <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
          Library // Evidence-First Documentation
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-5xl">
          Technical SEO Guides
        </h1>
        <p className="mt-3 text-base leading-relaxed text-[#5A5A55]">
          Practical guides written to accompany SEO Doctor’s diagnostic tools—focused on
          crawlability, indexing, on-page structure, and Core Web Vitals without filler or ranking
          promises.
        </p>
      </header>

      <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {SEO_GUIDES.map((guide) => (
          <Link
            key={guide.slug}
            href={`/guides/${guide.slug}`}
            className="group flex flex-col justify-between border border-[#D8D8D0] bg-white p-6 transition-colors hover:border-[#0A0A0A] motion-reduce:transition-none"
          >
            <div>
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-widest text-[#767670]">
                <span>{guide.category}</span>
                <span>{guide.readingTime}</span>
              </div>
              <h2 className="mt-3 text-lg font-bold tracking-tight text-[#0A0A0A] group-hover:text-[#FF3E00]">
                {guide.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#5A5A55]">{guide.excerpt}</p>
            </div>
            <span className="mt-5 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] group-hover:text-[#FF3E00]">
              Read guide <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
