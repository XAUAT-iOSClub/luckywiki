"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isSameArticleDraft,
  readArticleDraft,
  removeArticleDraft,
  writeArticleDraft,
  type ArticleDraft,
  type ArticleDraftValues,
} from "@/lib/articles/draft-storage";

const SAVE_DELAY_MS = 800;

/**
 * Backs unsaved edits up to localStorage and warns before the tab closes.
 * Returns the draft left behind by an earlier visit, if there is one, so the
 * author can choose to restore it.
 */
export function useArticleDraft({
  storageKey,
  values,
  initialValues,
  baseUpdatedAt,
}: {
  storageKey: string;
  values: ArticleDraftValues;
  initialValues: ArticleDraftValues;
  baseUpdatedAt: string;
}) {
  const [pendingDraft, setPendingDraft] = useState<ArticleDraft | null>(null);
  const isDirty = !isSameArticleDraft(values, initialValues);
  const latest = useRef({ baseUpdatedAt, isDirty, values });
  /** Set once the server accepted the edits, so they are not backed up again. */
  const settled = useRef(false);

  useEffect(() => {
    latest.current = { baseUpdatedAt, isDirty, values };
  });

  useEffect(() => {
    const stored = readArticleDraft(window.localStorage, storageKey);

    if (!stored || latest.current.isDirty) return;

    if (isSameArticleDraft(stored, latest.current.values)) {
      removeArticleDraft(window.localStorage, storageKey);
      return;
    }

    // Storage can only be read after hydration.
    setPendingDraft(stored);
  }, [storageKey]);

  const save = useCallback(() => {
    const current = latest.current;

    if (settled.current || !current.isDirty) return;

    writeArticleDraft(window.localStorage, storageKey, {
      ...current.values,
      baseUpdatedAt: current.baseUpdatedAt,
      savedAt: Date.now(),
    });
  }, [storageKey]);

  useEffect(() => {
    if (!isDirty) return;

    settled.current = false;
    const timer = window.setTimeout(save, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [isDirty, save, values]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (settled.current || !latest.current.isDirty) return;
      save();
      event.preventDefault();
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      // Links inside the app do not fire beforeunload.
      save();
    };
  }, [save]);

  const clearDraft = useCallback(() => {
    settled.current = true;
    setPendingDraft(null);
    removeArticleDraft(window.localStorage, storageKey);
  }, [storageKey]);

  const discardPendingDraft = useCallback(() => {
    setPendingDraft(null);
    removeArticleDraft(window.localStorage, storageKey);
    save();
  }, [save, storageKey]);

  const dismissPendingDraft = useCallback(() => setPendingDraft(null), []);

  return { clearDraft, discardPendingDraft, dismissPendingDraft, pendingDraft };
}
