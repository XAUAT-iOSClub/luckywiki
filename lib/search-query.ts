/** Bare query operators are syntax errors for the BM25 parser. */
const queryOperators = new Set(["and", "or", "not", "in", "to"]);

const lexicalStopWords = new Set([
  "怎么",
  "如何",
  "什么",
  "哪些",
  "哪里",
  "可以",
  "需要",
  "请问",
  "一下",
  "有没有",
  "是否",
  "我想",
  "想要",
  "为什么",
  "这个",
  "那个",
  "以及",
  "或者",
  "还是",
  "就是",
  "但是",
  "因为",
  "所以",
  "如果",
  "已经",
  "帮我",
  "告诉",
  "介绍",
  "关于",
  "相关",
  "一些",
  "多少",
  "的",
  "了",
  "吗",
  "呢",
  "是",
  "在",
  "我",
  "你",
  "他",
  "她",
  "它",
  "们",
  "和",
  "与",
  "或",
  "及",
  "有",
  "无",
  "就",
  "都",
  "也",
  "很",
  "太",
  "这",
  "那",
  "个",
  "些",
  "请",
  "帮",
  "想",
  "要",
  "能",
  "会",
  "可",
  "对",
  "从",
  "到",
  "把",
  "被",
  "让",
  "给",
  "用",
  "做",
  "说",
  "看",
  "找",
  "问",
  "答",
  "啊",
  "吧",
  "呀",
  "哦",
  "嗯",
  "how",
  "what",
  "which",
  "where",
  "when",
  "why",
  "who",
  "can",
  "could",
  "should",
  "would",
  "the",
  "and",
  "for",
  "with",
  "about",
  "please",
  "tell",
  "me",
  "do",
  "does",
  "is",
  "are",
  "to",
  "of",
  "in",
  "on",
  "a",
  "an",
  "i",
  "my",
]);

/**
 * Turn a natural-language question into a compact BM25 query.
 *
 * The full question rarely matches ParadeDB's tokenizer (for example
 * "校园卡怎么补办？" returns nothing), while its key terms do. Segments are
 * combined across adjacent single-character words so "校园" + "卡" still
 * becomes "校园卡", and question words split the phrase so "补" + "办" becomes
 * "补办" instead of a cross-word fragment.
 */
export function buildLexicalQuery(query: string) {
  return buildLexicalTerms(query).join(" OR ");
}

/** The individual key terms of a question, longest first. */
export function buildLexicalTerms(query: string): string[] {
  const cleaned = query
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return [];
  }

  if (typeof Intl.Segmenter !== "function") {
    return cleaned
      .split(" ")
      .filter((term) => !queryOperators.has(term.toLowerCase()));
  }

  const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
  const segments = Array.from(segmenter.segment(cleaned))
    .filter((part) => part.isWordLike)
    .map((part) => part.segment.trim())
    .filter(Boolean);

  const terms = new Set<string>();
  let run: string[] = [];

  for (const segment of segments) {
    if (lexicalStopWords.has(segment.toLowerCase())) {
      collectRunTerms(run, terms);
      run = [];
      continue;
    }

    run.push(segment);
  }
  collectRunTerms(run, terms);

  return Array.from(terms)
    .filter((term) => !queryOperators.has(term.toLowerCase()))
    .sort((left, right) => right.length - left.length || left.localeCompare(right))
    .slice(0, 8);
}

function collectRunTerms(segments: string[], terms: Set<string>) {
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]!;

    if (!isCjk(segment)) {
      if (segment.length >= 2) {
        terms.add(segment);
      }
      continue;
    }

    if (segment.length === 1) {
      const next = segments[index + 1];

      if (next && isCjk(next) && next.length === 1) {
        terms.add(segment + next);
      }

      continue;
    }

    terms.add(segment);

    // Extend a real word over adjacent single-character segments, which is how
    // the segmenter often splits names such as 校园 + 卡.
    let rightMerged = segment;
    for (let nextIndex = index + 1; nextIndex < segments.length; nextIndex += 1) {
      const next = segments[nextIndex]!;

      if (
        !isCjk(next) ||
        next.length !== 1 ||
        rightMerged.length + next.length > 4
      ) {
        break;
      }

      rightMerged += next;
      terms.add(rightMerged);
    }

    const preceding = segments[index - 1];
    const beforePreceding = segments[index - 2];
    const precedingIsCoveredSingle =
      preceding !== undefined &&
      preceding.length === 1 &&
      beforePreceding !== undefined &&
      isCjk(beforePreceding) &&
      beforePreceding.length >= 2;

    if (
      preceding &&
      isCjk(preceding) &&
      (preceding.length >= 2 || precedingIsCoveredSingle)
    ) {
      // A preceding word already extends to cover this single character.
      continue;
    }

    let leftMerged = segment;
    for (
      let previousIndex = index - 1;
      previousIndex >= 0;
      previousIndex -= 1
    ) {
      const previous = segments[previousIndex]!;

      if (
        !isCjk(previous) ||
        previous.length !== 1 ||
        leftMerged.length + previous.length > 4
      ) {
        break;
      }

      leftMerged = previous + leftMerged;
      terms.add(leftMerged);
    }
  }
}

function isCjk(value: string) {
  return /[\u3400-\u9fff]/.test(value);
}
