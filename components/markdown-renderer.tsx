import type { ComponentProps, ComponentType } from "react";
import type { Element, ElementContent, Root, Text } from "hast";
import {
  createCodeFenceComponentPlugin,
  createCustomSyntaxRemarkPlugin,
  rehypeFootnotesHeading,
  remarkSuperSub,
} from "@luckyfishes/markdown-core";
import ReactMarkdown from "react-markdown";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import type { Components, Options as ReactMarkdownOptions } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import rehypeSlug from "rehype-slug";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import {
  MarkdownAlert,
  MarkdownBadge,
  MarkdownComponentBlock,
  MarkdownComponentInline,
  MarkdownImage,
  MarkdownImageGalleryProvider,
  MarkdownInfographic,
  MarkdownPlantUML,
  MarkdownTabs,
  MarkdownTabsContent,
  MarkdownTabsList,
  MarkdownTabsTrigger,
  MarkdownTip,
  type MarkdownGalleryImage,
} from "@/components/markdown-custom-components";
import { CodeBlock } from "@/components/markdown-custom-components/code-block";
import { MarkdownMermaid } from "@/components/markdown-custom-components/mermaid";
import { rehypeMdxJsxElements } from "@/lib/markdown-mdx-elements";
import { cn } from "@/lib/utils";
import { visit } from "unist-util-visit";

const remarkRehypeOptions = {
  passThrough: ["mdxJsxFlowElement", "mdxJsxTextElement"] as never[],
};

function rehypeAddSourceLine() {
  return (tree: Root) => {
    visit(tree, "element", (node) => {
      if (node.position?.start?.line) {
        node.properties["data-line"] = node.position.start.line;
      }
    });
  };
}

function extractTabsLabelBlocks(markdown: string) {
  const blocks: string[][] = [];
  const lines = markdown.split(/\r?\n/);
  let index = 0;
  let openFence: { char: string; length: number } | null = null;

  while (index < lines.length) {
    const line = lines[index]?.trim() ?? "";
    const fenceMatch = line.match(/^(`{3,}|~{3,})/);

    if (openFence) {
      if (
        fenceMatch &&
        fenceMatch[1]?.[0] === openFence.char &&
        (fenceMatch[1]?.length ?? 0) >= openFence.length
      ) {
        openFence = null;
      }
      index += 1;
      continue;
    }

    if (fenceMatch) {
      openFence = {
        char: fenceMatch[1]![0]!,
        length: fenceMatch[1]!.length,
      };
      index += 1;
      continue;
    }

    if (line !== "::tabs") {
      index += 1;
      continue;
    }

    index += 1;
    const yamlLines: string[] = [];

    while (index < lines.length) {
      const current = lines[index]?.trim() ?? "";

      if (current === "---" || current === "::") {
        break;
      }

      yamlLines.push(lines[index] ?? "");
      index += 1;
    }

    blocks.push(parseTabsLabelsFromYaml(yamlLines.join("\n")));

    while (index < lines.length && (lines[index]?.trim() ?? "") !== "::") {
      index += 1;
    }

    if ((lines[index]?.trim() ?? "") === "::") {
      index += 1;
    }
  }

  return blocks;
}

function parseTabsLabelsFromYaml(yamlSource: string) {
  const labels: string[] = [];
  const lines = yamlSource.split(/\r?\n/);
  let inTabsList = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      continue;
    }

    if (line.startsWith("tabs:")) {
      const inlineArrayMatch = line.match(/^tabs:\s*\[(.*)\]\s*$/);

      if (inlineArrayMatch) {
        const values = inlineArrayMatch[1] ?? "";
        const matches =
          values.match(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^,]+)/g) ?? [];

        for (const match of matches) {
          const value = match
            .trim()
            .replace(/^['"]|['"]$/g, "")
            .trim();
          if (value) {
            labels.push(value);
          }
        }

        inTabsList = false;
        continue;
      }

      inTabsList = true;
      continue;
    }

    if (inTabsList && /^-\s+/.test(line)) {
      const value = line.replace(/^-\s+/, "").replace(/^['"]|['"]$/g, "").trim();
      if (value) {
        labels.push(value);
      }
      continue;
    }

    if (inTabsList && /^[A-Za-z][\w-]*:/.test(line)) {
      inTabsList = false;
    }
  }

  return labels;
}

type MdxJsxNode = {
  type: string;
  name?: string;
  children?: unknown[];
};

function remarkFixTabsLabels(markdown: string) {
  const tabLabelBlocks = extractTabsLabelBlocks(markdown);

  return (tree: unknown) => {
    if (!tree || typeof tree !== "object") {
      return;
    }

    let blockIndex = 0;

    visit(tree as Parameters<typeof visit>[0], "mdxJsxFlowElement", (node: MdxJsxNode) => {
      if (node?.name !== "Tabs") {
        return;
      }

      const labels = tabLabelBlocks[blockIndex] ?? [];
      blockIndex += 1;

      if (labels.length === 0) {
        return;
      }

      let triggerIndex = 0;

      const walk = (current: MdxJsxNode) => {
        if (!current || triggerIndex >= labels.length) {
          return;
        }

        if (
          current.type === "mdxJsxFlowElement" &&
          current.name === "TabsTrigger"
        ) {
          const label = labels[triggerIndex];
          if (label) {
            current.children = [{ type: "text", value: label }];
          }
          triggerIndex += 1;
          return;
        }

        if (Array.isArray(current.children)) {
          (current.children as MdxJsxNode[]).forEach(walk);
        }
      };

      walk(node);
    });
  };
}

function remarkSafeCustomSyntax() {
  const plugin = createCustomSyntaxRemarkPlugin();

  return (tree: unknown, file: unknown) => {
    try {
      return plugin(tree as never, file as never);
    } catch (error) {
      console.error("Markdown custom syntax render error:", error);
    }
  };
}

/** Fenced languages that render as a diagram instead of highlighted code. */
const diagramFences: Record<string, { tagName: string; property: string }> = {
  "language-mermaid": { tagName: "mdx-mermaid", property: "chart" },
  "language-plantuml": { tagName: "mdx-plantuml", property: "code" },
  "language-infographic": { tagName: "mdx-infographic", property: "syntax" },
};

function rehypeExtractDiagrams() {
  return (tree: Root) => {
    visit(tree, "element", (node) => {
      const codeNode = node.children[0];

      if (
        node.tagName !== "pre" ||
        codeNode?.type !== "element" ||
        codeNode.tagName !== "code"
      ) {
        return;
      }

      const className = codeNode.properties.className;
      const diagram = Array.isArray(className)
        ? className.map((name) => diagramFences[String(name)]).find(Boolean)
        : undefined;

      if (!diagram) {
        return;
      }

      const source = codeNode.children[0];
      node.tagName = diagram.tagName;
      node.properties = {
        [diagram.property]: source?.type === "text" ? source.value : "",
      };
      node.children = [];
    });
  };
}

function rehypeNormalizeAnchors() {
  return (tree: Root) => {
    visit(tree, "element", (node, _index, parent) => {
      const properties = node.properties;

      if (typeof properties.id === "string") {
        properties.id = properties.id.replace(
          /^user-content-user-content-/,
          "user-content-",
        );
      }

      if (typeof properties.href === "string") {
        properties.href = properties.href.replace(
          /^#user-content-user-content-/,
          "#user-content-",
        );
      }

      if (
        node.tagName === "a" &&
        parent?.type === "element" &&
        /^h[1-6]$/.test(parent.tagName) &&
        typeof parent.properties.id === "string"
      ) {
        properties.href = `#${parent.properties.id}`;
      }
    });
  };
}

function rehypeRuby() {
  return (tree: Root) => {
    visit(tree, "text", (node: Text, index, parent) => {
      if (!parent || typeof index !== "number") return;

      const value = node.value;
      const regex = /\[([^\]]+)\]\{([^}]+)\}/g;

      let match: RegExpExecArray | null;
      let lastIndex = 0;
      const replacements: ElementContent[] = [];
      let matched = false;

      while ((match = regex.exec(value)) !== null) {
        matched = true;
        if (match.index > lastIndex) {
          replacements.push({
            type: "text",
            value: value.slice(lastIndex, match.index),
          });
        }
        replacements.push({
          type: "element",
          tagName: "ruby",
          properties: {},
          children: [
            { type: "text", value: match[1] ?? "" },
            {
              type: "element",
              tagName: "rt",
              properties: {},
              children: [{ type: "text", value: match[2] ?? "" }],
            },
          ],
        });
        lastIndex = match.index + match[0].length;
      }

      if (!matched) return;

      if (lastIndex < value.length) {
        replacements.push({ type: "text", value: value.slice(lastIndex) });
      }

      parent.children.splice(index, 1, ...replacements);
    });
  };
}

function remarkAlert() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (tree: any) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    visit(tree, "blockquote", (node: any) => {
      const firstChild = node.children[0];
      if (firstChild?.type === "paragraph") {
        const firstText = firstChild.children[0];
        if (firstText?.type === "text") {
          const match = firstText.value.match(
            /^\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]\s*(?:\n|$)/i,
          );
          if (match) {
            const type = match[1].toUpperCase();
            node.data = node.data || {};
            node.data.hName = "mdx-alert";
            node.data.hProperties = { type };

            // Remove the [!TYPE] marker
            firstText.value = firstText.value.replace(
              /^\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]\s*(?:\n|$)/i,
              "",
            );

            // If the paragraph is now empty, remove it
            if (firstText.value === "" && firstChild.children.length === 1) {
              node.children.shift();
            } else if (firstText.value === "") {
              firstChild.children.shift();
            }
          }
        }
      }
    });
  };
}

const customTagNames = [
  "mdx-badge",
  "mdx-tip",
  "mdx-tabs",
  "mdx-tabs-list",
  "mdx-tabs-trigger",
  "mdx-tabs-content",
  "mdx-component-block",
  "mdx-component-inline",
  "mdx-mermaid",
  "mdx-plantuml",
  "mdx-infographic",
  "mdx-alert",
];

const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    "mdx-badge": ["shape"],
    "mdx-tip": ["copy", "text", "tip", "value"],
    "mdx-tabs": ["defaultValue"],
    "mdx-tabs-trigger": ["value"],
    "mdx-tabs-content": ["value"],
    "mdx-alert": ["type"],
    "mdx-component-block": [
      "data-language",
      "data-mdx-name",
      "data-mdx-props",
      "spec",
      "chart",
      "score",
      "title",
      "count",
    ],
    "mdx-component-inline": ["data-mdx-name", "data-mdx-props"],
    "mdx-mermaid": ["chart"],
    "mdx-plantuml": ["code"],
    "mdx-infographic": ["syntax"],
    details: ["className", "open"],
    summary: ["className"],
    input: ["type", "checked", "disabled"],
    code: ["className"],
    pre: ["className"],
    span: ["className"],
    div: ["className"],
    h1: ["id"],
    h2: ["id"],
    h3: ["id"],
    h4: ["id"],
    h5: ["id"],
    h6: ["id"],
  },
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    ...customTagNames,
    "input",
    "details",
    "summary",
    "ruby",
    "rt",
    "rp",
  ],
};

/**
 * Numbers every rendered image and records it for the lightbox. Working on the
 * final tree keeps the two in step: code samples are not counted, and encoded
 * URLs match because both sides read the same attribute.
 */
function rehypeCollectImages(images: MarkdownGalleryImage[]) {
  return (tree: Root) => {
    visit(tree, "element", (node) => {
      const { alt, src, title } = node.properties;

      if (node.tagName !== "img" || typeof src !== "string" || !src) {
        return;
      }

      const index = images.length;
      images.push({
        alt: typeof alt === "string" && alt ? alt : undefined,
        index,
        src,
        title: typeof title === "string" && title ? title : undefined,
      });
      node.properties["data-image-index"] = index;
    });
  };
}

/**
 * react-markdown hands every component its syntax tree `node`. Dropping it here
 * keeps it out of the server payload and off the DOM elements.
 */
function withoutNode<Props extends object>(Component: ComponentType<Props>) {
  return function MarkdownElement({ node, ...props }: Props & { node?: Element }) {
    void node;
    return <Component {...(props as unknown as Props)} />;
  };
}

function MarkdownPre({
  node,
  ...props
}: ComponentProps<typeof CodeBlock> & { node?: Element }) {
  const code = node?.children[0];
  const className =
    code?.type === "element" ? code.properties.className : undefined;
  const language = Array.isArray(className)
    ? className.join(" ").match(/language-([\w+#-]+)/)?.[1]
    : undefined;

  return <CodeBlock {...props} language={language} />;
}

function MarkdownImg({
  node,
  "data-image-index": imageIndex,
  ...props
}: ComponentProps<"img"> & {
  node?: Element;
  "data-image-index"?: number | string;
}) {
  void node;
  return (
    <MarkdownImage {...props} imageIndex={Number(imageIndex ?? 0)} />
  );
}

const markdownComponents = {
  pre: MarkdownPre,
  img: MarkdownImg,
  "mdx-alert": withoutNode(MarkdownAlert),
  "mdx-badge": withoutNode(MarkdownBadge),
  "mdx-component-block": withoutNode(MarkdownComponentBlock),
  "mdx-component-inline": withoutNode(MarkdownComponentInline),
  "mdx-infographic": withoutNode(MarkdownInfographic),
  "mdx-mermaid": withoutNode(MarkdownMermaid),
  "mdx-plantuml": withoutNode(MarkdownPlantUML),
  "mdx-tabs": withoutNode(MarkdownTabs),
  "mdx-tabs-content": withoutNode(MarkdownTabsContent),
  "mdx-tabs-list": withoutNode(MarkdownTabsList),
  "mdx-tabs-trigger": withoutNode(MarkdownTabsTrigger),
  "mdx-tip": withoutNode(MarkdownTip),
} as unknown as Components;

/**
 * Has no "use client" directive: article pages render it on the server, so the
 * parser, KaTeX and the highlighter never reach readers. The editor preview
 * and the chat import the same component into their client bundles.
 */
export function MarkdownRenderer({
  markdown,
  linkToSectionLabel = "Link to section",
  className,
  includeSourceLines = false,
}: {
  markdown: string;
  linkToSectionLabel?: string;
  className?: string;
  /** Adds `data-line` attributes, which the editor uses to sync scrolling. */
  includeSourceLines?: boolean;
}) {
  const images: MarkdownGalleryImage[] = [];
  const rehypePlugins: NonNullable<ReactMarkdownOptions["rehypePlugins"]> = [
    rehypeExtractDiagrams,
    createCodeFenceComponentPlugin,
    rehypeFootnotesHeading,
    rehypeMdxJsxElements,
    rehypeSlug,
    [
      rehypeAutolinkHeadings,
      {
        behavior: "append",
        properties: {
          className: ["anchor"],
          ariaLabel: linkToSectionLabel,
        },
      },
    ],
    rehypeRuby,
    [rehypeSanitize, sanitizeSchema],
    rehypeNormalizeAnchors,
    [rehypeCollectImages, images],
    rehypeHighlight,
    rehypeKatex,
    ...(includeSourceLines ? [rehypeAddSourceLine] : []),
  ];
  const remarkPlugins: NonNullable<ReactMarkdownOptions["remarkPlugins"]> = [
    remarkSafeCustomSyntax,
    remarkAlert,
    [remarkFixTabsLabels, markdown],
    [remarkGfm, { singleTilde: false }],
    remarkMath,
    remarkSuperSub,
  ];
  // Called as a plain function (it is synchronous and uses no hooks) because
  // the gallery needs the images that the plugins collect while it runs.
  const content = ReactMarkdown({
    children: markdown,
    components: markdownComponents,
    rehypePlugins,
    remarkPlugins,
    remarkRehypeOptions,
    skipHtml: true,
  });

  return (
    <MarkdownImageGalleryProvider images={images}>
      <div className={cn("markdown-body max-w-none", className)}>{content}</div>
    </MarkdownImageGalleryProvider>
  );
}
