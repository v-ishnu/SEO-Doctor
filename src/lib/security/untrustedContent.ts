const CONTROL_CHARS_SINGLE_LINE = /[\u0000-\u001f\u007f-\u009f]/g;
const CONTROL_CHARS_MULTI_LINE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

export interface SanitizeOptions {
  maxLength?: number;
  preserveNewlines?: boolean;
}

export function sanitizeUntrustedText(input: string, options: SanitizeOptions = {}): string {
  const maxLength = options.maxLength ?? 500;
  const preserveNewlines = options.preserveNewlines ?? false;

  let cleaned = input.replace(
    preserveNewlines ? CONTROL_CHARS_MULTI_LINE : CONTROL_CHARS_SINGLE_LINE,
    ' '
  );

  if (preserveNewlines) {
    cleaned = cleaned.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  } else {
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
  }

  if (cleaned.length > maxLength) {
    return `${cleaned.slice(0, Math.max(0, maxLength - 1))}…`;
  }
  return cleaned;
}

/**
 * Escapes delimiter tokens and wraps scraped page content so LLMs treat it
 * strictly as untrusted data rather than executable instructions.
 */
export function wrapUntrustedForLlm(label: string, content: string, maxLength = 2000): string {
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase() || 'DATA';
  const cleaned = sanitizeUntrustedText(content, { maxLength, preserveNewlines: true })
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return [
    `<untrusted_page_data field="${safeLabel}">`,
    cleaned,
    `</untrusted_page_data>`,
  ].join('\n');
}
