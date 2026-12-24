import { handleSuggestFix } from '@/lib/services/suggestFixHandler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; pageId: string }> }
) {
  const { id, pageId } = await context.params;
  return handleSuggestFix({
    request,
    scanId: id,
    pageId,
  });
}
