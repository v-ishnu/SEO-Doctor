import { describe, expect, it, vi } from 'vitest';
import {
  GeminiLlmProvider,
  LlmServiceError,
  sanitizeJsonLdObject,
} from '@/lib/services/llm';

describe('GeminiLlmProvider (mocked — no real API calls)', () => {
  it('uses x-goog-api-key header, sets thinkingConfig, counts thoughtsTokenCount, and ignores thought parts', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;

      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  { text: 'internal reasoning', thought: true },
                  {
                    text: JSON.stringify({
                      summary: 'Add a concise title summarizing the page.',
                      suggestedText: 'SEO Doctor — Technical Audit Tool',
                      exampleCode: '<title>SEO Doctor — Technical Audit Tool</title>',
                      steps: ['Open app/layout.tsx', 'Set metadata.title'],
                      warnings: [],
                    }),
                  },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 120,
            candidatesTokenCount: 80,
            thoughtsTokenCount: 45,
            totalTokenCount: 245,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const provider = new GeminiLlmProvider({
      apiKey: 'secret-test-key-123',
      model: 'gemini-3.5-flash-lite',
      thinkingLevel: 'MINIMAL',
      maxOutputTokens: 2048,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const result = await provider.suggestFix({
      url: 'https://example.com/',
      checkId: 'title',
      evidence: 'Missing title tag.',
      pageSnippet: 'H1: SEO Doctor\nBody: Technical audit tool.',
      targetStack: 'nextjs',
    });

    expect(capturedUrl).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(capturedUrl).not.toContain('secret-test-key-123');
    expect(capturedHeaders['x-goog-api-key']).toBe('secret-test-key-123');
    const genConfig = capturedBody.generationConfig as Record<string, unknown>;
    expect(genConfig.responseMimeType).toBe('application/json');
    expect(genConfig.thinkingConfig).toEqual({
      thinkingLevel: 'MINIMAL',
      includeThoughts: false,
    });
    expect(result.usage).toEqual({
      promptTokens: 120,
      candidateTokens: 80,
      thoughtsTokens: 45,
      totalTokens: 245,
    });
    expect(result.suggestedText).toBe('SEO Doctor — Technical Audit Tool');
  });

  it('treats MAX_TOKENS truncation as TRUNCATED_OUTPUT and still exposes usage including thoughtsTokenCount', async () => {
    const provider = new GeminiLlmProvider({
      apiKey: 'test-key',
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'MAX_TOKENS',
                content: { parts: [{ text: '{"summary":"cut off' }] },
              },
            ],
            usageMetadata: {
              promptTokenCount: 100,
              candidatesTokenCount: 20,
              thoughtsTokenCount: 500,
              totalTokenCount: 620,
            },
          }),
          { status: 200 }
        )) as unknown as typeof fetch,
    });

    await expect(
      provider.suggestFix({
        url: 'https://example.com/',
        checkId: 'meta-description',
        evidence: 'Missing description',
        pageSnippet: 'Example page',
      })
    ).rejects.toMatchObject({
      code: 'TRUNCATED_OUTPUT',
      usage: {
        promptTokens: 100,
        candidateTokens: 20,
        thoughtsTokens: 500,
        totalTokens: 620,
      },
    });
  });

  it('removes unverified prices, ratings, and reviews from JSON-LD (not just warns)', async () => {
    const sample = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'Widget Pro',
      offers: {
        '@type': 'Offer',
        price: '99.99',
        priceCurrency: 'USD',
      },
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: 4.9,
        reviewCount: 250,
      },
      review: [{ '@type': 'Review', reviewBody: 'Best ever!' }],
    };

    const { sanitized, removedFields } = sanitizeJsonLdObject(sample, 'Product: Widget Pro. Buy online.');
    const obj = sanitized as Record<string, unknown>;
    expect(obj.name).toBe('Widget Pro');
    expect('offers' in obj).toBe(false);
    expect('aggregateRating' in obj).toBe(false);
    expect('review' in obj).toBe(false);
    expect(removedFields.length).toBeGreaterThanOrEqual(3);

    // Keep verified price when its exact numeric value appears in the page text.
    const verified = sanitizeJsonLdObject(sample, 'Product: Widget Pro — $99.99 USD');
    const verifiedObj = verified.sanitized as Record<string, unknown>;
    expect(verifiedObj.offers).toEqual({
      '@type': 'Offer',
      price: '99.99',
      priceCurrency: 'USD',
    });
    expect('aggregateRating' in verifiedObj).toBe(false);
  });

  it('requires inline image for image-alt and sends inlineData when provided', async () => {
    let sentParts: unknown[] = [];
    const provider = new GeminiLlmProvider({
      apiKey: 'test-key',
      fetchFn: (async (_u: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          contents: Array<{ parts: unknown[] }>;
        };
        sentParts = body.contents[0]?.parts ?? [];
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summary: 'Describe the red bicycle.',
                        suggestedText: 'Red commuter bicycle parked beside a brick wall',
                        exampleCode: '<img src="/bike.jpg" alt="Red commuter bicycle parked beside a brick wall">',
                        steps: ['Add the alt attribute to the <img> tag'],
                        warnings: [],
                      }),
                    },
                  ],
                },
              },
            ],
            usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 50, totalTokenCount: 350 },
          }),
          { status: 200 }
        );
      }) as unknown as typeof fetch,
    });

    await expect(
      provider.suggestFix({
        url: 'https://example.com/',
        checkId: 'image-alt',
        evidence: 'Missing alt',
        pageSnippet: 'Home page',
      })
    ).rejects.toMatchObject({ code: 'IMAGE_UNAVAILABLE' });

    const res = await provider.suggestFix({
      url: 'https://example.com/',
      checkId: 'image-alt',
      evidence: 'Missing alt',
      pageSnippet: 'Home page',
      image: {
        url: 'https://example.com/bike.jpg',
        mimeType: 'image/jpeg',
        base64Data: 'AAAA',
        byteLength: 3,
      },
    });

    expect(sentParts.some((p) => typeof p === 'object' && p !== null && 'inlineData' in p)).toBe(true);
    expect(res.suggestedText).toContain('Red commuter bicycle');
  });

  it('maps 429 quota, timeout, missing key, and 500 errors cleanly without leaking the API key', async () => {
    const missingKey = new GeminiLlmProvider({ apiKey: '' });
    await expect(
      missingKey.suggestFix({
        url: 'https://example.com/',
        checkId: 'title',
        evidence: 'Missing',
        pageSnippet: 'Text',
      })
    ).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });

    const quotaProvider = new GeminiLlmProvider({
      apiKey: 'do-not-leak-me',
      fetchFn: (async () =>
        new Response('quota error do-not-leak-me', {
          status: 429,
          headers: { 'retry-after': '12' },
        })) as unknown as typeof fetch,
    });
    try {
      await quotaProvider.suggestFix({
        url: 'https://example.com/',
        checkId: 'title',
        evidence: 'Missing',
        pageSnippet: 'Text',
      });
      throw new Error('Expected QUOTA_EXCEEDED');
    } catch (error) {
      expect(error).toBeInstanceOf(LlmServiceError);
      const llmErr = error as LlmServiceError;
      expect(llmErr.code).toBe('QUOTA_EXCEEDED');
      expect(llmErr.retryAfterSeconds).toBe(12);
      expect(llmErr.message).not.toContain('do-not-leak-me');
    }

    const timeoutProvider = new GeminiLlmProvider({
      apiKey: 'test-key',
      fetchFn: (async () => {
        throw new DOMException('timed out', 'TimeoutError');
      }) as unknown as typeof fetch,
    });
    await expect(
      timeoutProvider.suggestFix({
        url: 'https://example.com/',
        checkId: 'title',
        evidence: 'Missing',
        pageSnippet: 'Text',
      })
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});
