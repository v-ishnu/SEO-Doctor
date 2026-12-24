const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel/Sheets) by prefixing a
 * single quote whenever the raw or leading-whitespace-trimmed value starts
 * with `=`, `+`, `-`, `@`, tab, or carriage return, then applies RFC 4180
 * quoting.
 */
export function escapeCsvCell(rawValue: unknown): string {
  const stringValue =
    rawValue === null || rawValue === undefined ? '' : String(rawValue);

  const safeValue =
    FORMULA_PREFIX_REGEX.test(stringValue) ||
    FORMULA_PREFIX_REGEX.test(stringValue.trimStart())
      ? `'${stringValue}`
      : stringValue;

  if (/[",\r\n]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

export function buildCsvDocument(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
