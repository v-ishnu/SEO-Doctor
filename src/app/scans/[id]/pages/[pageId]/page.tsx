import type { Metadata } from 'next';
import { PageDetailClient } from '@/components/PageDetailClient';

export const metadata: Metadata = {
  title: 'Page Audit Detail | SEO Doctor',
  robots: { index: false, follow: false },
};

export default async function PageDetailRoute({
  params,
}: {
  params: Promise<{ id: string; pageId: string }>;
}) {
  const { id, pageId } = await params;
  return <PageDetailClient scanId={id} pageId={pageId} />;
}
