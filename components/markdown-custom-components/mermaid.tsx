"use client";

import { useEffect, useId, useState } from "react";
import { useTheme } from "next-themes";
import { normalizeMermaidChart } from "@/lib/mermaid";

export function MarkdownMermaid({ chart }: { chart?: string }) {
  const [svg, setSvg] = useState("");
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (!chart) return;

    let cancelled = false;

    // Mermaid is by far the largest renderer, so only pages that contain a
    // diagram download it.
    void import("mermaid")
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          theme: resolvedTheme === "dark" ? "dark" : "default",
          // Chart source comes from authors and from the AI agent: `strict`
          // escapes HTML in labels and disables click handlers.
          securityLevel: "strict",
        });

        const result = await mermaid.render(id, normalizeMermaidChart(chart));

        if (!cancelled) {
          setSvg(result.svg);
        }
      })
      .catch((error) => {
        console.error("Mermaid render error:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [chart, id, resolvedTheme]);

  if (!chart) return null;

  return (
    <div
      className="mt-6 flex justify-center overflow-x-auto rounded-lg border border-border/70 bg-muted/20 p-4"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
