"use client";

import { ErrorPage, type ErrorPageProps } from "@/components/error-page";

/** Keeps the wiki sidebar and search usable when one page fails. */
export default function Error(props: ErrorPageProps) {
  return <ErrorPage {...props} />;
}
