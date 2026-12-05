import { headers } from "next/headers";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Locale } from "@/lib/i18n/config";
import { localizeHref } from "@/lib/i18n/config";
import { auth } from "@/lib/auth";
import {
  canAccessAdminShell,
  canComment,
  canManageUsers,
} from "@/lib/auth/permissions";

export const getCurrentSession = cache(async () => {
  return auth.api.getSession({
    headers: await headers(),
  });
});

export async function requireSession(locale: Locale, nextPath: string) {
  // Auth checks and their redirects must run per request. Without this, a
  // build-time prerender sees no session and bakes a NEXT_REDIRECT shell that
  // the CDN can cache and serve to signed-in users (see admin articles page).
  await connection();
  const session = await getCurrentSession();

  if (!session) {
    redirect(
      `${localizeHref(locale, "/auth/sign-in")}?next=${encodeURIComponent(nextPath)}`,
    );
  }

  return session;
}

export async function requireAuthorSession(locale: Locale) {
  const session = await requireSession(locale, localizeHref(locale, "/admin"));

  if (!canAccessAdminShell(session.user)) {
    redirect(localizeHref(locale, "/wiki"));
  }

  return session;
}

export async function requireRootSession(
  locale: Locale,
  unauthorizedRedirectPath = localizeHref(locale, "/wiki"),
) {
  const session = await requireSession(locale, localizeHref(locale, "/admin"));

  if (!canManageUsers(session.user)) {
    redirect(unauthorizedRedirectPath);
  }

  return session;
}

export async function requireVerifiedSession(locale: Locale, nextPath: string) {
  const session = await requireSession(locale, nextPath);

  if (!canComment(session.user)) {
    redirect(`${localizeHref(locale, "/auth/verify-email")}?status=required`);
  }

  return session;
}
