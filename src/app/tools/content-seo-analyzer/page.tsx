import { Breadcrumbs } from '@/components/Breadcrumbs';
import { ContentSeoAnalyzerClient } from '@/components/ContentSeoAnalyzerClient';
import { JsonLd } from '@/components/JsonLd';
import { getEnv } from '@/lib/env';
import {
  buildBreadcrumbJsonLd,
  buildPageMetadata,
  buildWebPageJsonLd,
} from '@/lib/seo/siteConfig';

export const metadata = buildPageMetadata({
  title: 'Content SEO Analyzer (Pro & Agency) | SEO Doctor',
  description:
    'Analyze written articles, blog posts, and landing page copy for keyword optimization, heading structure, readability, intent alignment, and actionable on-page improvements. Available exclusively on active Pro and Agency plans.',
  path: '/tools/content-seo-analyzer',
});

export default function ContentSeoAnalyzerPage() {
  const env = getEnv();
  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'SEO Tools', path: '/tools' },
    { name: 'Content SEO Analyzer', path: '/tools/content-seo-analyzer' },
  ];

  return (
    <div className="py-10 sm:py-14">
      <JsonLd
        data={[
          buildWebPageJsonLd({
            name: 'Content SEO Analyzer',
            description: metadata.description ?? '',
            path: '/tools/content-seo-analyzer',
          }),
          buildBreadcrumbJsonLd(breadcrumbs),
        ]}
      />

      <Breadcrumbs items={breadcrumbs} />

      <header className="mb-8 max-w-3xl border-b border-[#D8D8D0] pb-6">
        <p className="font-mono text-xs uppercase tracking-widest text-[#FF3E00]">
          Paid Plan Tool {'//'} Independent Draft Analysis
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#0A0A0A] sm:text-5xl">
          Content SEO Analyzer
        </h1>
        <p className="mt-3 text-base leading-relaxed text-[#5A5A55]">
          Paste any article, blog post, or landing page draft—no URL required—to receive a
          deterministic 0–100 diagnostic score, category breakdown, prioritized issues, and
          actionable improvement suggestions. Original content is never overwritten.
        </p>
      </header>

      <ContentSeoAnalyzerClient maxChars={env.CONTENT_ANALYSIS_MAX_CHARS} />
    </div>
  );
}
