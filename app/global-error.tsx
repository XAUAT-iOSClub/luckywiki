"use client";

import { useEffect } from "react";

/**
 * Replaces the root layout when it fails, so neither the stylesheet nor the
 * dictionaries can be relied on here.
 */
export default function GlobalError({
  error,
  unstable_retry: retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="zh-CN">
      <body
        style={{
          alignItems: "center",
          display: "flex",
          fontFamily: "system-ui, sans-serif",
          justifyContent: "center",
          margin: 0,
          minHeight: "100vh",
          padding: 24,
          textAlign: "center",
        }}
      >
        <title>页面加载失败 · Something went wrong</title>
        <main role="alert">
          <h1 style={{ fontSize: 24 }}>页面加载失败</h1>
          <p>服务暂时出了点问题，请重试。</p>
          <p lang="en">Something went wrong. Please try again.</p>
          {error.digest ? <p><code>{error.digest}</code></p> : null}
          <button onClick={() => retry()} type="button">
            重试 / Try again
          </button>
        </main>
      </body>
    </html>
  );
}
