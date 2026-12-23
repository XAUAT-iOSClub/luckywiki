import { prisma } from "@/lib/prisma";
import { extractMarkdownPlainText } from "@/lib/text";
import { Prisma } from "@/generated/prisma/client";
import { ArticleStatus } from "@/generated/prisma/enums";
import { buildLexicalTerms } from "@/lib/search-query";

const SEARCH_PAGE_SIZE = 10;
export const MAX_SEARCH_QUERY_LENGTH = 128;
export const MAX_SEARCH_PAGE_SIZE = 20;
const EXCERPT_WINDOW = 150;

export class SearchInputError extends Error {}

export type SearchResult = {
  id: string;
  path: string;
  title: string;
  description: string | null;
  tags: string[];
  score: number;
  excerpt: string | null;
  matchField: string;
  updatedAt: Date;
};

export type SearchResults = {
  results: SearchResult[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  query: string;
};

type RankedSearchRow = {
  id: string;
  path: string;
  title: string;
  description: string | null;
  tags: string[];
  markdown: string;
  updatedAt: Date;
  score: number;
  totalCount: number;
};

/**
 * Ranks on ids only and joins the article body back for the requested page, so
 * the database never materializes the markdown of every match. `totalCount`
 * is kept even when the requested page is past the last result.
 */
async function runRankedSearch(
  matched: Prisma.Sql,
  terms: string[],
  { query, page, pageSize }: { query: string; page: number; pageSize: number },
): Promise<SearchResults> {
  const offset = (page - 1) * pageSize;
  const rows = await prisma.$queryRaw<
    Array<{ totalCount: number } & (RankedSearchRow | { id: null })>
  >(
    Prisma.sql`
      WITH matched AS (${matched}),
      counted AS (
        SELECT COUNT(*)::int AS "totalCount" FROM matched
      ),
      paged AS (
        SELECT id, score, "updatedAt"
        FROM matched
        ORDER BY score DESC, "updatedAt" DESC, id
        LIMIT ${pageSize} OFFSET ${offset}
      )
      SELECT
        c."totalCount", p.id, p.score, p."updatedAt",
        a.path, a.title, a.description, a.tags, a.markdown
      FROM counted c
      LEFT JOIN paged p ON TRUE
      LEFT JOIN articles a ON a.id = p.id
      ORDER BY p.score DESC, p."updatedAt" DESC, p.id
    `,
  );
  const totalCount = rows[0]?.totalCount ?? 0;

  return {
    results: rows
      .filter((row): row is RankedSearchRow => row.id !== null)
      .map((row) => toSearchResult({ ...row, score: Number(row.score) }, query, terms)),
    totalCount,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    query,
  };
}

/** Picks the public fields explicitly: the article body must never leak out. */
export function toSearchResult(
  row: Omit<SearchResult, "excerpt" | "matchField"> & { markdown: string },
  query: string,
  terms: string[] = [],
): SearchResult {
  return {
    id: row.id,
    path: row.path,
    title: row.title,
    description: row.description,
    tags: row.tags,
    score: row.score,
    excerpt: generateExcerpt(row.markdown, query, terms),
    matchField: getMatchField(row.title, row.description, row.markdown, query, terms),
    updatedAt: row.updatedAt,
  };
}

async function searchWithPgTrgm(
  query: string,
  page: number,
  pageSize: number,
): Promise<SearchResults> {
  const pattern = `%${escapeLikePattern(query)}%`;

  return runRankedSearch(
    Prisma.sql`
      SELECT
        a.id,
        a.updated_at AS "updatedAt",
        GREATEST(
          similarity(a.title, ${query}),
          COALESCE(similarity(a.description, ${query}), 0),
          similarity(a.markdown, ${query})
        ) AS score
      FROM articles a
      WHERE a.status = 'PUBLISHED'
        AND (
          a.title ILIKE ${pattern}
          OR a.description ILIKE ${pattern}
          OR a.markdown ILIKE ${pattern}
          OR ${query} = ANY(a.tags)
        )
    `,
    [],
    { query, page, pageSize },
  );
}

/**
 * ParadeDB's BM25 index is substantially better at ranking long markdown
 * documents than an ILIKE predicate. Keep this query isolated so a missing
 * or incompatible pg_search index can safely fall back to pg_trgm below.
 *
 * The raw question is not a valid query: "校园卡怎么补办？" matches nothing and
 * characters such as `(` are syntax errors, so only its key terms are sent.
 */
async function searchWithParadeDb(
  query: string,
  terms: string[],
  page: number,
  pageSize: number,
): Promise<SearchResults> {
  const lexicalQuery = terms.join(" OR ");

  return runRankedSearch(
    Prisma.sql`
      SELECT
        a.id,
        a.updated_at AS "updatedAt",
        paradedb.score(a.id) AS score
      FROM articles a
      WHERE a.status = 'PUBLISHED'
        AND (
          a.title @@@ ${lexicalQuery}
          OR a.description @@@ ${lexicalQuery}
          OR a.markdown @@@ ${lexicalQuery}
          OR ${query} = ANY(a.tags)
        )
    `,
    terms,
    { query, page, pageSize },
  );
}

function escapeLikePattern(value: string) {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

async function searchWithFallback(
  query: string,
  page: number,
  pageSize: number,
): Promise<SearchResults> {
  const where: Prisma.ArticleWhereInput = {
    status: ArticleStatus.PUBLISHED,
    OR: [
      { title: { contains: query, mode: "insensitive" } },
      { description: { contains: query, mode: "insensitive" } },
      { markdown: { contains: query, mode: "insensitive" } },
      { tags: { has: query } },
    ],
  };
  const [articles, totalCount] = await Promise.all([
    prisma.article.findMany({
      where,
      select: {
        id: true,
        path: true,
        title: true,
        description: true,
        tags: true,
        markdown: true,
        updatedAt: true,
      },
      orderBy: [{ updatedAt: "desc" }, { path: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.article.count({ where }),
  ]);

  const scored = articles
    .map((article) =>
      toSearchResult(
        { ...article, score: computeFallbackScore(article, query) },
        query,
      ),
    )
    .sort((a, b) => b.score - a.score);

  return {
    results: scored,
    totalCount,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    query,
  };
}

function computeFallbackScore(
  article: {
    title: string;
    description: string | null;
    tags: string[];
    markdown: string;
  },
  query: string,
): number {
  const q = query.toLowerCase();
  let score = 0;

  if (article.title.toLowerCase().includes(q)) {
    score += 100;
    score += Math.max(0, 10 - article.title.length / 5);
  }

  if (article.tags.some((tag) => tag.toLowerCase() === q)) {
    score += 90;
  }

  if (article.description?.toLowerCase().includes(q)) {
    score += 70;
  }

  const plainText = extractMarkdownPlainText(article.markdown).toLowerCase();
  const occurrences = plainText.split(q).length - 1;
  if (occurrences > 0) {
    score += Math.min(50, 20 + occurrences * 5);
  }

  return score;
}

function getMatchField(
  title: string,
  description: string | null,
  markdown: string,
  query: string,
  terms: string[],
): string {
  const needles = [query, ...terms].map((needle) => needle.toLowerCase());
  const matches = (value: string | null) => {
    const lowered = value?.toLowerCase();
    return Boolean(lowered && needles.some((needle) => lowered.includes(needle)));
  };

  if (matches(title)) return "title";
  if (matches(description)) return "description";
  if (matches(markdown)) return "content";
  return "tags";
}

function generateExcerpt(
  markdown: string,
  query: string,
  terms: string[],
): string | null {
  const plainText = extractMarkdownPlainText(markdown);
  if (!plainText) return null;

  const lowerText = plainText.toLowerCase();
  let matchIndex = -1;
  let matchLength = 0;

  // Prefer the exact query, then the most specific key term.
  for (const needle of [query, ...terms]) {
    matchIndex = lowerText.indexOf(needle.toLowerCase());
    if (matchIndex !== -1) {
      matchLength = needle.length;
      break;
    }
  }

  if (matchIndex === -1) {
    return plainText.length > EXCERPT_WINDOW
      ? `${plainText.slice(0, EXCERPT_WINDOW).trimEnd()}...`
      : plainText;
  }

  const half = Math.floor(EXCERPT_WINDOW / 2);
  let start = Math.max(0, matchIndex - half);
  let end = Math.min(plainText.length, matchIndex + matchLength + half);

  if (start > 0) {
    while (start > 0 && !isExcerptBoundary(plainText[start])) {
      start--;
    }
  }

  if (end < plainText.length) {
    while (end < plainText.length && !isExcerptBoundary(plainText[end])) {
      end++;
    }
  }

  let excerpt = "";
  if (start > 0) excerpt += "...";
  excerpt += plainText.slice(start, end).trim();
  if (end < plainText.length) excerpt += "...";

  return excerpt;
}

function isExcerptBoundary(char: string): boolean {
  return /[\s，,。.！!？?；;：:、\n]/.test(char);
}

export async function searchArticles(options: {
  query: string;
  page?: number;
  pageSize?: number;
}): Promise<SearchResults> {
  const query = options.query.trim();
  const page = Math.max(1, Math.floor(options.page ?? 1) || 1);
  const pageSize = Math.min(
    MAX_SEARCH_PAGE_SIZE,
    Math.max(1, Math.floor(options.pageSize ?? SEARCH_PAGE_SIZE) || SEARCH_PAGE_SIZE),
  );

  if (query.length > MAX_SEARCH_QUERY_LENGTH) {
    throw new SearchInputError(`Query must be ${MAX_SEARCH_QUERY_LENGTH} characters or fewer.`);
  }

  if (!query) {
    return {
      results: [],
      totalCount: 0,
      page: 1,
      pageSize,
      totalPages: 0,
      query: "",
    };
  }

  const terms = buildLexicalTerms(query);

  if (terms.length > 0 && (await isExtensionAvailable("pg_search"))) {
    try {
      const results = await searchWithParadeDb(query, terms, page, pageSize);

      // BM25 matches whole tokens only. Partial words ("Swi") find nothing, so
      // let the substring search below have a go instead of giving up.
      if (results.totalCount > 0) {
        return results;
      }
    } catch (error) {
      // A ParadeDB index may not have been created yet; keep search usable
      // while an operator runs the migration or reindex command.
      console.warn("[search] ParadeDB BM25 query unavailable", error);
    }
  }

  if (await isExtensionAvailable("pg_trgm")) {
    return searchWithPgTrgm(query, page, pageSize);
  }
  return searchWithFallback(query, page, pageSize);
}

/** Installed extensions do not disappear, so only positive answers are kept. */
const availableExtensions = new Set<string>();

async function isExtensionAvailable(name: "pg_search" | "pg_trgm") {
  if (availableExtensions.has(name)) {
    return true;
  }

  try {
    const result = await prisma.$queryRaw<Array<{ installed: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM pg_extension WHERE extname = ${name}
      ) AS "installed"
    `;
    const installed = result[0]?.installed ?? false;

    if (installed) {
      availableExtensions.add(name);
    }

    return installed;
  } catch {
    return false;
  }
}
