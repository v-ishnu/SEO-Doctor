import { describe, expect, it } from 'vitest';
import { checkStructuredData } from '@/lib/checks/structuredData';
import { makeContext } from './helpers';

describe('checkStructuredData', () => {
  it('passes for valid JSON-LD with @context and @type', () => {
    const html = `<html><head>
      <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Organization","name":"SEO Doctor"}
      </script>
    </head></html>`;
    const res = checkStructuredData(makeContext({ html }));
    expect(res.status).toBe('pass');
    expect(res.evidence).toContain('Organization');
  });

  it('warns when missing or incomplete and fails for broken JSON only', () => {
    expect(checkStructuredData(makeContext()).status).toBe('warn');
    expect(
      checkStructuredData(
        makeContext({ html: '<script type="application/ld+json">{"name":"Missing fields"}</script>' })
      ).status
    ).toBe('warn');
    expect(
      checkStructuredData(makeContext({ html: '<script type="application/ld+json">{bad json</script>' })).status
    ).toBe('fail');
    expect(checkStructuredData(makeContext({ html: null })).status).toBe('not_checked');
  });
});
