import { PageDetailClient } from '@/components/PageDetailClient';

export default async function PageDetailRoute({
  params,
}: {
  params: Promise<{ id: string; pageId: string }>;
}) {
  const { id, pageId } = await params;
  return <PageDetailClient scanId={id} pageId={pageId} />;
}
