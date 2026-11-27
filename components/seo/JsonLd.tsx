import { serializeJsonLd, type JsonLdDocument } from "@/lib/schema";

interface JsonLdProps {
  data: JsonLdDocument;
  id?: string;
}

/**
 * Deterministic server-safe JSON-LD injector.
 * Produces identical HTML during SSR and hydration with `<` safely escaped.
 */
export function JsonLd({ data, id }: JsonLdProps) {
  return (
    <script
      id={id}
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
