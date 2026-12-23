import { cacheLife } from "next/cache";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { WikiHtmlRenderer } from "@/components/wiki-html-renderer";

/**
 * Renders an article on the server and caches the result. The content itself is
 * the cache key, so an edit always produces a fresh entry and no tag is needed.
 */
export async function WikiArticleBody({
  content,
  format,
  linkToSectionLabel,
}: {
  content: string;
  format: "html" | "markdown";
  linkToSectionLabel: string;
}) {
  "use cache";
  cacheLife("max");

  return format === "html" ? (
    <WikiHtmlRenderer html={content} />
  ) : (
    <MarkdownRenderer linkToSectionLabel={linkToSectionLabel} markdown={content} />
  );
}
