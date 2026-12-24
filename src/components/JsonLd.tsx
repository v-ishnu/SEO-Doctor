/**
 * Safely renders a JSON-LD structured data script tag.
 * Escapes `<` to `\u003c` so untrusted/dynamic strings can never close the script element.
 */
export function JsonLd({ data }: { data: Record<string, unknown> | Array<Record<string, unknown>> }) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
