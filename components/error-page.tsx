"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/provider";

export type ErrorPageProps = {
  error: Error & { digest?: string };
  unstable_retry: () => void;
};

export function ErrorPage({ error, unstable_retry: retry }: ErrorPageProps) {
  const t = useT();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-[60svh] flex-1 items-center justify-center px-5 py-16">
      <div
        className="w-full max-w-md rounded-xl border border-border/70 bg-card p-8 text-center"
        role="alert"
      >
        <h1 className="text-[24px] font-semibold tracking-[-0.015em] text-balance">
          {t.errorPage.title}
        </h1>
        <p className="mt-2 text-[13px] leading-6 text-muted-foreground">
          {t.errorPage.description}
        </p>
        {error.digest ? (
          <p className="mt-2 font-mono text-[11.5px] text-muted-foreground">
            {t.errorPage.reference}: {error.digest}
          </p>
        ) : null}
        <Button className="mt-6" onClick={() => retry()} size="sm" type="button">
          {t.errorPage.retry}
        </Button>
      </div>
    </div>
  );
}
