import { sanitizeArticleHtml } from "@/lib/html-sanitize";

type WikiHtmlRendererProps = {
  html: string;
};

/**
 * Server component on purpose: the browser only ever receives sanitized HTML,
 * and the parser stays out of the client bundle.
 */
export function WikiHtmlRenderer({ html }: WikiHtmlRendererProps) {
  return (
    <div
      className="wiki-html-content"
      dangerouslySetInnerHTML={{ __html: sanitizeArticleHtml(html) }}
    />
  );
}
