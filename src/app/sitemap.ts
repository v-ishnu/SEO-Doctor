import type { MetadataRoute } from 'next';
import { SEO_GUIDES } from '@/lib/seo/guidesCatalog';
import { buildCanonicalUrl } from '@/lib/seo/siteConfig';
import { SEO_TOOLS } from '@/lib/seo/toolsCatalog';

export default function sitemap(): MetadataRoute.Sitemap {
  const staticPages: MetadataRoute.Sitemap = [
    {
      url: buildCanonicalUrl('/'),
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: buildCanonicalUrl('/tools'),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: buildCanonicalUrl('/guides'),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
  ];

  const toolPages: MetadataRoute.Sitemap = SEO_TOOLS.map((tool) => ({
    url: buildCanonicalUrl(`/tools/${tool.slug}`),
    changeFrequency: 'monthly',
    priority: 0.85,
  }));

  const guidePages: MetadataRoute.Sitemap = SEO_GUIDES.map((guide) => ({
    url: buildCanonicalUrl(`/guides/${guide.slug}`),
    lastModified: new Date(`${guide.dateModified}T00:00:00.000Z`),
    changeFrequency: 'monthly',
    priority: 0.75,
  }));

  return [...staticPages, ...toolPages, ...guidePages];
}
