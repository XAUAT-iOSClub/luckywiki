import type { Element, Root, RootContent } from "hast";
import rehypeParse from "rehype-parse";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { unified } from "unified";
import { SKIP, visit } from "unist-util-visit";

type SanitizeSchema = NonNullable<Parameters<typeof rehypeSanitize>[0]>;

const layoutTags = [
  "abbr", "address", "article", "aside", "audio", "caption", "center", "cite",
  "col", "colgroup", "figcaption", "figure", "font", "footer", "header",
  "hgroup", "iframe", "main", "mark", "nav", "section", "small", "style",
  "time", "track", "u", "video", "wbr", "bdi", "bdo",
];

/** Static shapes only: no `foreignObject`, `use`, `animate` or `set`. */
const svgTags = [
  "svg", "g", "defs", "title", "desc", "path", "rect", "circle", "ellipse",
  "line", "polyline", "polygon", "text", "tspan", "linearGradient",
  "radialGradient", "stop", "clipPath", "mask", "pattern", "marker",
];

const svgAttributes = [
  "viewBox", "xmlns", "preserveAspectRatio", "d", "cx", "cy", "r", "rx", "ry",
  "x", "y", "x1", "x2", "y1", "y2", "dx", "dy", "points", "transform", "fill",
  "fillOpacity", "fillRule", "stroke", "strokeWidth", "strokeLinecap",
  "strokeLinejoin", "strokeDashArray", "strokeDashOffset", "strokeOpacity",
  "opacity", "offset", "stopColor", "stopOpacity", "gradientUnits",
  "gradientTransform", "clipPath", "clipRule", "mask", "textAnchor",
  "dominantBaseline", "fontFamily", "fontSize", "fontWeight", "markerEnd",
  "markerStart", "markerWidth", "markerHeight", "refX", "refY", "orient",
  "patternUnits",
];

const schema: SanitizeSchema = {
  ...defaultSchema,
  // Authors link to their own ids and the table of contents reads them, so ids
  // are kept as written. `name` stays prefixed: it is what clobbers `document`.
  clobber: ["name"],
  tagNames: [...(defaultSchema.tagNames ?? []), ...layoutTags, ...svgTags],
  attributes: {
    ...defaultSchema.attributes,
    a: ["href", "target", "rel", "download", "hrefLang"],
    img: ["src", "srcSet", "sizes", "alt", "width", "height", "loading", "decoding"],
    source: ["src", "srcSet", "sizes", "type", "media"],
    video: [
      "src", "poster", "controls", "loop", "muted", "playsInline", "preload",
      "width", "height",
    ],
    audio: ["src", "controls", "loop", "muted", "preload"],
    track: ["src", "kind", "label", "srcLang", "default"],
    iframe: ["src", "width", "height", "allowFullScreen", "loading", "frameBorder"],
    ol: ["start", "type", "reversed"],
    li: ["value"],
    details: ["open"],
    time: ["dateTime"],
    font: ["color", "size", "face"],
    td: ["colSpan", "rowSpan", "headers", "align", "vAlign"],
    th: ["colSpan", "rowSpan", "headers", "scope", "align", "vAlign"],
    col: ["span"],
    colgroup: ["span"],
    // GitHub narrows `class` on these; the shared rule below should apply.
    code: [],
    h2: [],
    section: [],
    ul: [],
    ...Object.fromEntries(svgTags.map((tagName) => [tagName, svgAttributes])),
    "*": [
      "className", "id", "style", "title", "lang", "dir", "role", "align",
      "width", "height", "hidden", "tabIndex", "data*",
      "ariaLabel", "ariaLabelledBy", "ariaDescribedBy", "ariaHidden",
      "ariaCurrent", "ariaExpanded", "ariaControls", "ariaLive",
    ],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ["http", "https", "mailto", "tel"],
    src: ["http", "https", "data"],
    poster: ["http", "https"],
  },
  // The default schema forces every <input> to be a disabled checkbox and adds
  // GitHub specific ancestors; only the former is useful here.
  required: { input: { disabled: true, type: "checkbox" } },
  // Dropped together with their content. The last two switch the HTML parser
  // between namespaces, which is how markup is hidden from sanitizers.
  strip: [
    "script", "noscript", "template", "object", "embed", "applet",
    "foreignObject", "math",
  ],
};

/** `position: fixed|sticky` could cover the site's own controls. */
const overlayPosition = /position\s*:\s*(?:-webkit-)?(?:fixed|sticky)/gi;
const legacyScriptStyle = /expression\s*\(|javascript\s*:|-moz-binding|behavior\s*:/i;

function isForeignContent(ancestors: Array<Root | Element>) {
  return ancestors.some(
    (ancestor) => ancestor.type === "element" && ancestor.tagName === "svg",
  );
}

/** Rules that depend on more than a tag or attribute name. */
function rehypeRestrictEmbeds() {
  return (tree: Root) => {
    const ancestors = new Map<Element, Array<Root | Element>>();

    visit(tree, "element", (node, index, parent) => {
      const chain = parent
        ? [
            ...(parent.type === "element" ? (ancestors.get(parent) ?? []) : []),
            parent as Root | Element,
          ]
        : [];
      ancestors.set(node, chain);

      const remove = (): [typeof SKIP, number] => {
        parent!.children.splice(index!, 1);
        return [SKIP, index!];
      };

      if (node.tagName === "style") {
        // `<style>` holds raw text in HTML but markup inside SVG. Allowing it
        // there is a classic way to smuggle elements past a sanitizer.
        if (isForeignContent(chain)) {
          return remove();
        }

        for (const child of node.children as RootContent[]) {
          if (child.type === "text") {
            child.value = child.value
              .replace(/@import[^;]*(?:;|$)/gi, "")
              // CSS never needs a tag; media ranges such as `(width < 5px)` do
              // not match.
              .replace(/<(?=[a-z!/?])/gi, "")
              .replace(overlayPosition, "position:relative");
          }
        }
        return;
      }

      if (node.tagName === "iframe") {
        const src = typeof node.properties.src === "string" ? node.properties.src : "";

        if (!/^https:\/\//i.test(src)) {
          return remove();
        }

        node.children = [];
        node.properties.sandbox =
          "allow-scripts allow-same-origin allow-popups allow-presentation";
        node.properties.referrerPolicy = "strict-origin-when-cross-origin";
      }

      if (
        typeof node.properties.src === "string" &&
        /^\s*data:/i.test(node.properties.src) &&
        !(node.tagName === "img" && /^\s*data:image\//i.test(node.properties.src))
      ) {
        delete node.properties.src;
      }

      if (node.tagName === "a" && node.properties.target) {
        node.properties.target = "_blank";
        node.properties.rel = ["noopener", "noreferrer"];
      }

      if (typeof node.properties.style === "string") {
        if (legacyScriptStyle.test(node.properties.style)) {
          delete node.properties.style;
        } else {
          node.properties.style = node.properties.style.replace(
            overlayPosition,
            "position:relative",
          );
        }
      }
    });
  };
}

const processor = unified()
  .use(rehypeParse, { fragment: true })
  .use(rehypeSanitize, schema)
  .use(rehypeRestrictEmbeds)
  .use(rehypeStringify)
  .freeze();

const MAX_PASSES = 5;

/**
 * Makes an author's HTML article safe to inline into a wiki page. Layout,
 * classes, inline styles, `<style>` blocks, media, static SVG and https embeds
 * are kept. Anything that can run script on our origin is removed: scripts,
 * event handlers, `javascript:` URLs, forms and same-document frames.
 *
 * The browser parses the result again, and malformed nesting can turn into a
 * different tree when it does. The output is therefore only returned once
 * another parse no longer changes it. Input that never settles is shown as text.
 */
export function sanitizeArticleHtml(html: string): string {
  let output = html;

  try {
    output = String(processor.processSync(html));

    for (let pass = 0; pass < MAX_PASSES; pass += 1) {
      const next = String(processor.processSync(output));

      if (next === output) {
        return output;
      }

      output = next;
    }
  } catch (error) {
    // The parser throws on a few malformed inputs (`<svg><template>`). One bad
    // article must not take its page down.
    console.error("[html-sanitize] could not parse article HTML", error);
  }

  return escapeHtml(output);
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
