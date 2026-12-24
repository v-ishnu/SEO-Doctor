import { describe, expect, it } from 'vitest';
import { buildCsvDocument, escapeCsvCell } from '@/lib/export/csv';

describe('CSV export formula-injection protection', () => {
  it('neutralizes formula-injection prefixes and quotes RFC 4180 delimiters', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+cmd|/c calc')).toBe("'+cmd|/c calc");
    expect(escapeCsvCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvCell('@IMPORTXML("http://evil")')).toBe('"\'@IMPORTXML(""http://evil"")"');
    expect(escapeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(escapeCsvCell('  =spaced')).toBe("'  =spaced");
    expect(escapeCsvCell('Plain title, "quoted"')).toBe('"Plain title, ""quoted"""');
    expect(escapeCsvCell('Safe value')).toBe('Safe value');
  });

  it('builds valid CRLF CSV documents', () => {
    const csv = buildCsvDocument(['url', 'title'], [['https://example.com', '=evil()']]);
    expect(csv).toBe("url,title\r\nhttps://example.com,'=evil()\r\n");
  });
});
