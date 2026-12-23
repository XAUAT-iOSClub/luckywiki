"use client";

import type { ChangeEvent, ClipboardEvent, FormEvent } from "react";
import {
  useActionState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import Editor from "@monaco-editor/react";
import type { editor } from "monaco-editor";
import {
  AlertCircle,
  ImageUp,
  Loader2,
  Eye,
  Edit3,
  Download,
  History,
  Link2,
  Sparkles,
  Bold,
  Italic,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Code,
  Quote,
  Table as TableIcon,
  Minus,
  Settings2,
  Layout,
  X,
  FolderOpen,
} from "lucide-react";
import { ArticleStatus } from "@/generated/prisma/enums";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { HtmlPreview } from "@/components/html-preview";
import { PathPicker } from "@/components/path-picker";
import { MediaPicker } from "@/components/admin/media-picker";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarTrigger,
} from "@/components/ui/menubar";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { FormActionState, PathChangePreviewActionResult } from "@/app/actions/admin";
import {
  MAX_SUMMARY_DESCRIPTION_CHARS,
  MAX_SUMMARY_INPUT_MARKDOWN_CHARS,
  type ArticleSummaryAction,
} from "@/lib/articles/summary-contract";
import type { PathChangePreview } from "@/lib/articles/path-change";
import { useArticleDraft } from "@/hooks/use-article-draft";
import {
  getArticleDraftKey,
  isSameArticleDraft,
  type ArticleDraft,
  type ArticleDraftValues,
} from "@/lib/articles/draft-storage";
import { formatDateTime, formatTemplate } from "@/lib/i18n/format";
import { useLocale, useT } from "@/lib/i18n/provider";
import { buildImageHtml, buildImageMarkdown } from "@/lib/media/markdown";
import { navigateAfterAction } from "@/lib/navigate-after-action";
import { canonicalizePath } from "@/lib/wiki/path";
import { cn } from "@/lib/utils";

const monacoLoading = (
  <div className="flex items-center justify-center h-full text-muted-foreground">
    <Loader2 className="size-5 animate-spin mr-2" />
    Loading editor...
  </div>
);

type ArticleEditorProps = {
  /** Omitted while creating a new article. */
  articleId?: string;
  action: (state: FormActionState, formData: FormData) => Promise<FormActionState>;
  initialState: FormActionState;
  initialValues?: {
    title: string;
    path: string;
    description: string | null;
    tags: string[];
    editor: string | null;
    markdown: string;
    status: ArticleStatus;
    /** Version this editor starts from, used to detect concurrent edits. */
    updatedAt: string;
  };
  summaryAction?: ArticleSummaryAction;
  /** Server-side preview of a path change while editing an existing article. */
  previewAction?: (nextPath: string) => Promise<PathChangePreviewActionResult>;
  submitLabel: string;
  historyHref?: string;
  exportHref?: string;
};

function toDraftValues(
  article?: ArticleEditorProps["initialValues"],
): ArticleDraftValues {
  return {
    title: article?.title ?? "",
    path: article?.path ?? "",
    description: article?.description ?? "",
    tags: article?.tags.join(", ") ?? "",
    editor: article?.editor ?? "markdown",
    markdown: article?.markdown ?? "",
    status: article?.status ?? ArticleStatus.DRAFT,
  };
}

export function ArticleEditor({
  articleId,
  action,
  initialState,
  initialValues,
  summaryAction,
  previewAction,
  submitLabel,
  historyHref,
  exportHref,
}: ArticleEditorProps) {
  const t = useT();
  const locale = useLocale();
  const { resolvedTheme } = useTheme();
  const formRef = useRef<HTMLFormElement | null>(null);
  const pathConfirmedRef = useRef(false);
  const submitterRef = useRef<HTMLElement | null>(null);
  const [title, setTitle] = useState(initialValues?.title ?? "");
  const [path, setPath] = useState(initialValues?.path ?? "");
  const [description, setDescription] = useState(initialValues?.description ?? "");
  const [tags, setTags] = useState(initialValues?.tags.join(", ") ?? "");
  const [editorName, setEditorName] = useState(initialValues?.editor ?? "markdown");
  const [markdown, setMarkdown] = useState(initialValues?.markdown ?? "");
  const [status, setStatus] = useState<ArticleStatus>(
    initialValues?.status ?? ArticleStatus.DRAFT,
  );
  const [baseUpdatedAt, setBaseUpdatedAt] = useState(initialValues?.updatedAt ?? "");
  /** The stored version that unsaved changes are measured against. */
  const [baseline, setBaseline] = useState(() => ({
    values: toDraftValues(initialValues),
    updatedAt: initialValues?.updatedAt ?? "",
  }));
  const [isSaved, setIsSaved] = useState(false);
  const values = useMemo<ArticleDraftValues>(
    () => ({ title, path, description, tags, editor: editorName, markdown, status }),
    [title, path, description, tags, editorName, markdown, status],
  );
  const { clearDraft, discardPendingDraft, dismissPendingDraft, pendingDraft } =
    useArticleDraft({
      storageKey: getArticleDraftKey(articleId),
      values,
      initialValues: baseline.values,
      baseUpdatedAt,
    });
  const [isPathPickerOpen, setIsPathPickerOpen] = useState(false);
  const [isPathConfirmOpen, setIsPathConfirmOpen] = useState(false);
  const [isPreviewingPath, setIsPreviewingPath] = useState(false);
  const [pathPreview, setPathPreview] = useState<PathChangePreview | null>(null);
  const [pathPreviewError, setPathPreviewError] = useState<string | null>(null);
  const [rewriteLinks, setRewriteLinks] = useState(true);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryIsAi, setSummaryIsAi] = useState(false);
  const [isConfirmingSummaryOverwrite, setIsConfirmingSummaryOverwrite] = useState(false);
  const [mode, setMode] = useState<"edit" | "preview" | "split">("split");
  const isHtmlEditor = editorName === "html";
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const monacoEditorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const isSyncingRef = useRef(false);
  // Next.js hides visited pages instead of unmounting them, which runs effect
  // cleanups. Monaco disposes itself in its cleanup but cannot start again, so
  // it is unmounted together with the page and mounted anew when it is shown.
  const [isMonacoMounted, setIsMonacoMounted] = useState(false);
  useLayoutEffect(() => {
    // Being shown again is only observable through an effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsMonacoMounted(true);
    return () => {
      monacoEditorRef.current = null;
      setIsMonacoMounted(false);
    };
  }, []);
  // Monaco owns the text and only reports changes. As a controlled input it
  // dropped characters: whenever a key was pressed before React had caught up
  // with the previous one, the outdated `value` was written back over it. Text
  // that comes from elsewhere is therefore pushed in once, explicitly.
  const [replacement, setReplacement] = useState<{ text: string } | null>(null);
  const appliedReplacementRef = useRef<{ text: string } | null>(null);
  useEffect(() => {
    if (!replacement || appliedReplacementRef.current === replacement) return;

    appliedReplacementRef.current = replacement;
    const monacoEditor = monacoEditorRef.current;
    const model = monacoEditor?.getModel();

    // Without a mounted editor there is nothing to do: it starts from `markdown`.
    if (!monacoEditor || !model || model.getValue() === replacement.text) return;

    monacoEditor.pushUndoStop();
    monacoEditor.executeEdits("replace", [
      { range: model.getFullModelRange(), text: replacement.text },
    ]);
    monacoEditor.pushUndoStop();
  }, [replacement]);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // Sync scroll: editor → preview
  const syncEditorToPreview = useCallback(() => {
    const monacoEditor = monacoEditorRef.current;
    const preview = previewContainerRef.current;
    if (!monacoEditor || !preview || isSyncingRef.current) return;

    const visibleRanges = monacoEditor.getVisibleRanges();
    if (visibleRanges.length === 0) return;

    const topVisibleLine = visibleRanges[0].startLineNumber;
    const model = monacoEditor.getModel();
    if (!model) return;

    if (topVisibleLine <= 1) {
      preview.scrollTo({ top: 0, behavior: "auto" });
      return;
    }

    const editorScrollTop = monacoEditor.getScrollTop();
    const editorScrollHeight = monacoEditor.getScrollHeight();
    const editorClientHeight = monacoEditor.getLayoutInfo().height;

    if (editorScrollTop + editorClientHeight >= editorScrollHeight - 5) {
      preview.scrollTo({ top: preview.scrollHeight - preview.clientHeight, behavior: "auto" });
      return;
    }

    const previewElements = preview.querySelectorAll("[data-line]");
    let targetElement: HTMLElement | null = null;
    let prevElement: HTMLElement | null = null;

    for (let i = 0; i < previewElements.length; i++) {
      const el = previewElements[i] as HTMLElement;
      const line = parseInt(el.getAttribute("data-line") || "0", 10);
      if (line >= topVisibleLine) {
        targetElement = el;
        break;
      }
      prevElement = el;
    }

    if (targetElement) {
      const targetLine = parseInt(targetElement.getAttribute("data-line") || "0", 10);
      const prevLine = prevElement ? parseInt(prevElement.getAttribute("data-line") || "0", 10) : 1;

      const containerRect = preview.getBoundingClientRect();
      const targetRect = targetElement.getBoundingClientRect();
      const targetTop = targetRect.top - containerRect.top + preview.scrollTop;

      let offset = 0;
      if (targetLine !== prevLine && prevElement) {
        const prevRect = prevElement.getBoundingClientRect();
        const prevTop = prevRect.top - containerRect.top + preview.scrollTop;
        const ratio = (topVisibleLine - prevLine) / (targetLine - prevLine);
        offset = prevTop + ratio * (targetTop - prevTop);
      } else {
        offset = targetTop;
      }

      preview.scrollTop = offset - 40;
    }
  }, []);

  // Sync scroll: preview → editor
  const syncPreviewToEditor = useCallback(() => {
    const monacoEditor = monacoEditorRef.current;
    const preview = previewContainerRef.current;
    if (!monacoEditor || !preview || isSyncingRef.current) return;

    const previewScrollTop = preview.scrollTop;
    const previewScrollHeight = preview.scrollHeight;
    const previewClientHeight = preview.clientHeight;

    if (previewScrollTop <= 5) {
      monacoEditor.setScrollTop(0);
      return;
    }

    const editorScrollHeight = monacoEditor.getScrollHeight();
    const editorClientHeight = monacoEditor.getLayoutInfo().height;

    if (previewScrollTop + previewClientHeight >= previewScrollHeight - 5) {
      monacoEditor.setScrollTop(editorScrollHeight - editorClientHeight);
      return;
    }

    const previewElements = preview.querySelectorAll("[data-line]");
    let topElement: HTMLElement | null = null;
    let bottomElement: HTMLElement | null = null;

    for (let i = 0; i < previewElements.length; i++) {
      const el = previewElements[i] as HTMLElement;
      const containerRect = preview.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const elTop = elRect.top - containerRect.top;

      if (elTop >= 0) {
        bottomElement = el;
        break;
      }
      topElement = el;
    }

    if (bottomElement) {
      const topLine = topElement ? parseInt(topElement.getAttribute("data-line") || "1", 10) : 1;
      const bottomLine = parseInt(bottomElement.getAttribute("data-line") || "1", 10);

      const containerRect = preview.getBoundingClientRect();
      const topRect = topElement ? topElement.getBoundingClientRect() : { top: containerRect.top };
      const bottomRect = bottomElement.getBoundingClientRect();

      const topPos = topRect.top - containerRect.top;
      const bottomPos = bottomRect.top - containerRect.top;

      const ratio = bottomPos !== topPos ? (0 - topPos) / (bottomPos - topPos) : 0;
      const targetLine = topLine + ratio * (bottomLine - topLine);

      const model = monacoEditor.getModel();
      if (model) {
        const totalLines = model.getLineCount();
        const lineHeight = editorScrollHeight / totalLines;
        monacoEditor.setScrollTop((targetLine - 1) * lineHeight);
      }
    }
  }, []);

  const handlePreviewScroll = useCallback(() => {
    if (mode !== "split" || isSyncingRef.current) return;
    isSyncingRef.current = true;
    syncPreviewToEditor();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        isSyncingRef.current = false;
      });
    });
  }, [mode, syncPreviewToEditor]);

  const imageUploadMessages = {
    FILE_TOO_LARGE: t.admin.articleEditor.uploadErrors.fileTooLarge,
    INVALID_FILE_TYPE: t.admin.articleEditor.uploadErrors.invalidFileType,
    MISSING_FILE: t.admin.articleEditor.uploadErrors.missingFile,
    UNAUTHORIZED: t.admin.articleEditor.uploadErrors.unauthorized,
    UPLOAD_FAILED: t.admin.articleEditor.uploadErrors.uploadFailed,
    UPLOAD_NOT_CONFIGURED: t.admin.articleEditor.uploadErrors.uploadNotConfigured,
  } as const;

  function handleDescriptionChange(value: string) {
    setDescription(value);
    setSummaryIsAi(false);
    setSummaryError(null);
    setIsConfirmingSummaryOverwrite(false);
  }

  async function requestSummary(force = false) {
    if (!summaryAction || isGeneratingSummary) {
      return;
    }

    if (description.trim() && !force) {
      setIsConfirmingSummaryOverwrite(true);
      return;
    }

    setIsConfirmingSummaryOverwrite(false);
    setIsGeneratingSummary(true);
    setSummaryError(null);

    try {
      const result = await summaryAction({
        title: title.trim(),
        markdown: markdown.slice(0, MAX_SUMMARY_INPUT_MARKDOWN_CHARS),
      });

      if ("summary" in result) {
        setDescription(result.summary);
        setSummaryIsAi(true);
      } else {
        setSummaryError(result.error);
      }
    } catch {
      setSummaryError(t.feedback.somethingWentWrong);
    } finally {
      setIsGeneratingSummary(false);
    }
  }

  function applyValues(next: ArticleDraftValues) {
    setTitle(next.title);
    setPath(next.path);
    setDescription(next.description);
    setTags(next.tags);
    setEditorName(next.editor);
    setMarkdown(next.markdown);
    setReplacement({ text: next.markdown });
    setStatus(next.status);
    setSummaryIsAi(false);
  }

  function restoreDraft(draft: ArticleDraft) {
    applyValues(draft);
    // Keep the version the draft was written against. If the article has moved
    // on since then, saving reports the conflict instead of hiding it.
    setBaseUpdatedAt(draft.baseUpdatedAt);
    dismissPendingDraft();
  }

  // Next.js keeps visited pages mounted and refreshes the open page after a
  // Server Action, so a newer version can arrive at any time. It is adopted
  // only when that loses nothing. Otherwise the editor keeps its text and its
  // old base version, and saving reports the conflict.
  if (
    initialValues &&
    initialValues.updatedAt !== baseline.updatedAt &&
    (isSaved || isSameArticleDraft(values, baseline.values))
  ) {
    const latest = toDraftValues(initialValues);
    setBaseline({ values: latest, updatedAt: initialValues.updatedAt });
    setBaseUpdatedAt(initialValues.updatedAt);
    setIsSaved(false);
    applyValues(latest);
  }

  async function saveArticle(
    previousState: FormActionState,
    formData: FormData,
  ): Promise<FormActionState> {
    const result = await action(previousState, formData);

    if (result.success?.startsWith("/")) {
      clearDraft();
      setIsSaved(true);

      if (!initialValues) {
        // The browser may restore this page from its back/forward cache. It
        // must not offer the article that was just created a second time.
        applyValues(toDraftValues());
      }

      navigateAfterAction(result.success);
    }

    return result;
  }

  const [state, formAction] = useActionState(saveArticle, initialState);

  const insertMarkdownAtCursor = useCallback((snippet: string) => {
    const monacoEditor = monacoEditorRef.current;
    if (!monacoEditor) {
      setMarkdown((prev) => prev + snippet);
      return;
    }

    const selection = monacoEditor.getSelection();
    if (!selection) return;

    const model = monacoEditor.getModel();
    if (!model) return;

    const before = model.getValueInRange({
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: selection.startLineNumber,
      endColumn: selection.startColumn,
    });
    const after = model.getValueInRange({
      startLineNumber: selection.endLineNumber,
      startColumn: selection.endColumn,
      endLineNumber: model.getLineCount(),
      endColumn: model.getLineMaxColumn(model.getLineCount()),
    });

    const needsLeadingNewline = before.length > 0 && !before.endsWith("\n");
    const needsTrailingNewline = after.length > 0 && !after.startsWith("\n");
    const insertedSnippet = `${needsLeadingNewline ? "\n" : ""}${snippet}${needsTrailingNewline ? "\n" : ""}`;

    monacoEditor.executeEdits("insert", [
      {
        range: {
          startLineNumber: selection.startLineNumber,
          startColumn: selection.startColumn,
          endLineNumber: selection.endLineNumber,
          endColumn: selection.endColumn,
        },
        text: insertedSnippet,
      },
    ]);

    const insertLines = insertedSnippet.split("\n");
    const lastLineLength = insertLines[insertLines.length - 1].length;
    const endLineNumber = selection.startLineNumber + insertLines.length - 1;
    const endColumn = insertLines.length === 1 ? selection.startColumn + lastLineLength : lastLineLength + 1;

    monacoEditor.setSelection({
      startLineNumber: endLineNumber,
      startColumn: endColumn,
      endLineNumber: endLineNumber,
      endColumn: endColumn,
    });
    monacoEditor.focus();
  }, []);

  const insertCodeAtCursor = useCallback((snippet: string) => {
    const monacoEditor = monacoEditorRef.current;
    if (!monacoEditor) {
      setMarkdown((prev) => prev + snippet);
      return;
    }

    const selection = monacoEditor.getSelection();
    if (!selection) return;

    const model = monacoEditor.getModel();
    if (!model) return;

    const before = model.getValueInRange({
      startLineNumber: 1,
      startColumn: 1,
      endLineNumber: selection.startLineNumber,
      endColumn: selection.startColumn,
    });
    const after = model.getValueInRange({
      startLineNumber: selection.endLineNumber,
      startColumn: selection.endColumn,
      endLineNumber: model.getLineCount(),
      endColumn: model.getLineMaxColumn(model.getLineCount()),
    });

    const needsLeadingNewline = before.length > 0 && !before.endsWith("\n");
    const needsTrailingNewline = after.length > 0 && !after.startsWith("\n");
    const insertedSnippet = `${needsLeadingNewline ? "\n" : ""}${snippet}${needsTrailingNewline ? "\n" : ""}`;

    monacoEditor.executeEdits("insert", [
      {
        range: {
          startLineNumber: selection.startLineNumber,
          startColumn: selection.startColumn,
          endLineNumber: selection.endLineNumber,
          endColumn: selection.endColumn,
        },
        text: insertedSnippet,
      },
    ]);

    const insertLines = insertedSnippet.split("\n");
    const lastLineLength = insertLines[insertLines.length - 1].length;
    const endLineNumber = selection.startLineNumber + insertLines.length - 1;
    const endColumn = insertLines.length === 1 ? selection.startColumn + lastLineLength : lastLineLength + 1;

    monacoEditor.setSelection({
      startLineNumber: endLineNumber,
      startColumn: endColumn,
      endLineNumber: endLineNumber,
      endColumn: endColumn,
    });
    monacoEditor.focus();
  }, []);

  async function uploadImage(file: File) {
    setIsUploadingImage(true);

    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("alt", file.name.replace(/\.[^.]+$/u, ""));

      const response = await fetch("/api/uploads/images", {
        body: formData,
        method: "POST",
      });
      const payload = (await response.json()) as {
        code?: keyof typeof imageUploadMessages;
        error?: string;
        markdown?: string;
      };

      if (!response.ok || !payload.markdown) {
        const message =
          (payload.code ? imageUploadMessages[payload.code] : undefined) ??
          payload.error ??
          t.feedback.somethingWentWrong;

        throw new Error(message);
      }

      if (editorName === "html") {
        const urlMatch = payload.markdown.match(/\((https?:\/\/[^\s)]+)\)/);
        const altMatch = payload.markdown.match(/!\[([^\]]*)\]/);
        const imgUrl = urlMatch?.[1] ?? payload.markdown;
        const imgAlt = altMatch?.[1] ?? file.name.replace(/\.[^.]+$/u, "");
        insertMarkdownAtCursor(`<img src="${imgUrl}" alt="${imgAlt}" />`);
      } else {
        insertMarkdownAtCursor(payload.markdown);
      }
    } catch (error) {
      console.error(
        error instanceof Error ? error.message : t.feedback.somethingWentWrong,
      );
    } finally {
      setIsUploadingImage(false);
    }
  }

  function handlePathSelect(selectedPath: string) {
    const segments = path.split("/").filter(Boolean);
    const currentSlug = segments[segments.length - 1] || "";
    const newPath = selectedPath ? `${selectedPath}/${currentSlug}` : currentSlug;
    setPath(newPath);
  }

  function canonicalizeOrNull(value: string) {
    try {
      return canonicalizePath(value.trim());
    } catch {
      return null;
    }
  }

  // A path change is a move, not a metadata edit: confirm it (with a preview of
  // the affected pages, redirects and links) before the server action runs.
  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    if (!previewAction || pathConfirmedRef.current || !initialValues) {
      return;
    }

    const nextPath = canonicalizeOrNull(path);
    const currentPath = canonicalizeOrNull(initialValues.path);

    if (nextPath === null || nextPath === currentPath) {
      return;
    }

    event.preventDefault();
    submitterRef.current = (event.nativeEvent as SubmitEvent).submitter;
    setPathPreview(null);
    setPathPreviewError(null);
    setIsPathConfirmOpen(true);
    setIsPreviewingPath(true);

    void previewAction(path)
      .then((result) => {
        setPathPreview(result.preview);
        setPathPreviewError(result.ok ? null : result.error);
      })
      .catch(() => {
        setPathPreviewError(t.feedback.somethingWentWrong);
      })
      .finally(() => {
        setIsPreviewingPath(false);
      });
  }

  function handlePathConfirm() {
    setIsPathConfirmOpen(false);
    pathConfirmedRef.current = true;
    // Keep the original button: "overwrite" is sent by the one that was pressed.
    formRef.current?.requestSubmit(
      submitterRef.current?.isConnected ? submitterRef.current : null,
    );
    // requestSubmit fires the submit event synchronously; reset afterwards so a
    // later edit still goes through the confirmation again.
    pathConfirmedRef.current = false;
  }

  async function handleImageInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    await uploadImage(file);
  }

  async function handleMarkdownPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const imageItem = Array.from(event.clipboardData.items).find((item) =>
      item.type.startsWith("image/"),
    );
    const file = imageItem?.getAsFile();

    if (!file) {
      return;
    }

    event.preventDefault();
    await uploadImage(file);
  }

  return (
    <form
      action={formAction}
      className="relative flex h-[calc(100dvh-3.5rem)] flex-col overflow-hidden bg-background"
      onSubmit={handleFormSubmit}
      ref={formRef}
    >
      {/* Hidden inputs for metadata to be included in form submission */}
      <input type="hidden" name="title" value={title} />
      <input type="hidden" name="path" value={path} />
      <input type="hidden" name="status" value={status} />
      <input type="hidden" name="tags" value={tags} />
      <input type="hidden" name="editor" value={editorName} />
      <input type="hidden" name="description" value={description} />
      <input type="hidden" name="markdown" value={markdown} />
      <input type="hidden" name="baseUpdatedAt" value={baseUpdatedAt} />
      <input type="hidden" name="rewriteLinks" value={rewriteLinks ? "1" : "0"} />

      {/* Main Working Area: Editor & Preview */}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Unified Header Toolbar */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-card/70 px-3 py-2 backdrop-blur-xl">
          {/* Left: Tools */}
          <div className="flex items-center gap-2">
            {isHtmlEditor ? (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<h1 class="text-3xl font-bold"></h1>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  H1
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<h2 class="text-2xl font-semibold"></h2>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  H2
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<h3 class="text-xl font-medium"></h3>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  H3
                </Button>
                <div className="mx-1 h-4 w-px bg-border/60" />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<p class="text-base leading-relaxed"></p>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  P
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<p class="text-sm text-zinc-500 dark:text-zinc-400"></p>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Text
                </Button>
                <div className="mx-1 h-4 w-px bg-border/60" />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<div class="flex items-center gap-4">
  <div class="flex-1"></div>
  <div class="flex-1"></div>
</div>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Flex
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<div class="grid grid-cols-2 md:grid-cols-3 gap-4">
  <div></div>
  <div></div>
  <div></div>
</div>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Grid
                </Button>
                <div className="mx-1 h-4 w-px bg-border/60" />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<div class="rounded-xl bg-white dark:bg-zinc-800 shadow-sm border border-zinc-200 dark:border-zinc-700 p-6">
</div>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Card
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => insertCodeAtCursor(`<button class="px-4 py-2 rounded-full bg-blue-600 text-white font-medium hover:bg-blue-700 transition-colors">
  Button
</button>`)}
                  className="h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  Btn
                </Button>
              </div>
            ) : (
              <Menubar className="h-8 gap-0.5 rounded-md border-0 bg-transparent p-0">
              <MenubarMenu>
                <MenubarTrigger className="h-7 rounded-md px-2.5 text-[12px] font-medium tracking-normal text-muted-foreground">
                  <Heading1 className="size-3.5 mr-1.5" /> {t.admin.articleEditor.menubar.headings}
                </MenubarTrigger>
                <MenubarContent className="rounded-lg">
                  <MenubarItem onClick={() => insertMarkdownAtCursor("# ")} className="text-[12.5px]">
                    <Heading1 className="size-4 mr-2" /> {t.admin.articleEditor.menubar.heading1}
                  </MenubarItem>
                  <MenubarItem onClick={() => insertMarkdownAtCursor("## ")} className="text-[12.5px]">
                    <Heading2 className="size-4 mr-2" /> {t.admin.articleEditor.menubar.heading2}
                  </MenubarItem>
                  <MenubarItem onClick={() => insertMarkdownAtCursor("### ")} className="text-[12.5px]">
                    <Heading3 className="size-4 mr-2" /> {t.admin.articleEditor.menubar.heading3}
                  </MenubarItem>
                </MenubarContent>
              </MenubarMenu>

              <MenubarMenu>
                <MenubarTrigger className="h-7 rounded-md px-2.5 text-[12px] font-medium tracking-normal text-muted-foreground">
                  {t.admin.articleEditor.menubar.format}
                </MenubarTrigger>
                <MenubarContent className="rounded-lg">
                  <MenubarItem onClick={() => insertMarkdownAtCursor("**Bold Text**")} className="text-[12.5px]">
                    <Bold className="size-4 mr-2" /> {t.admin.articleEditor.menubar.bold}
                  </MenubarItem>
                  <MenubarItem onClick={() => insertMarkdownAtCursor("*Italic Text*")} className="text-[12.5px]">
                    <Italic className="size-4 mr-2" /> {t.admin.articleEditor.menubar.italic}
                  </MenubarItem>
                  <MenubarSeparator />
                  <MenubarItem onClick={() => insertMarkdownAtCursor("> Quote")} className="text-[12.5px]">
                    <Quote className="size-4 mr-2" /> {t.admin.articleEditor.menubar.blockquote}
                  </MenubarItem>
                  <MenubarItem onClick={() => insertMarkdownAtCursor("---")} className="text-[12.5px]">
                    <Minus className="size-4 mr-2" /> {t.admin.articleEditor.menubar.separator}
                  </MenubarItem>
                </MenubarContent>
              </MenubarMenu>

              <MenubarMenu>
                <MenubarTrigger className="h-7 rounded-md px-2.5 text-[12px] font-medium tracking-normal text-muted-foreground">
                  {t.admin.articleEditor.menubar.list}
                </MenubarTrigger>
                <MenubarContent className="rounded-lg">
                  <MenubarItem onClick={() => insertMarkdownAtCursor("- Item")} className="text-[12.5px]">
                    <List className="size-4 mr-2" /> {t.admin.articleEditor.menubar.bulletList}
                  </MenubarItem>
                  <MenubarItem onClick={() => insertMarkdownAtCursor("1. Item")} className="text-[12.5px]">
                    <ListOrdered className="size-4 mr-2" /> {t.admin.articleEditor.menubar.numberedList}
                  </MenubarItem>
                </MenubarContent>
              </MenubarMenu>

              <MenubarMenu>
                <MenubarTrigger className="h-7 rounded-md px-2.5 text-[12px] font-medium tracking-normal text-muted-foreground">
                  {t.admin.articleEditor.menubar.insert}
                </MenubarTrigger>
                <MenubarContent className="rounded-lg">
                  <MenubarItem onClick={() => insertMarkdownAtCursor("```\nCode Block\n```")} className="text-[12.5px]">
                    <Code className="size-4 mr-2" /> {t.admin.articleEditor.menubar.codeBlock}
                  </MenubarItem>
                  <MenubarItem onClick={() => insertMarkdownAtCursor("| Header | Header |\n| --- | --- |\n| Cell | Cell |")} className="text-[12.5px]">
                    <TableIcon className="size-4 mr-2" /> {t.admin.articleEditor.menubar.table}
                  </MenubarItem>
                  <MenubarItem onClick={() => insertMarkdownAtCursor("[Link Text](url)")} className="text-[12.5px]">
                    <Link2 className="size-4 mr-2" /> {t.admin.articleEditor.menubar.link}
                  </MenubarItem>
                </MenubarContent>
              </MenubarMenu>
            </Menubar>
            )}

            <div className="mx-1 hidden h-4 w-px bg-border/60 sm:block" />

            <input
              ref={fileInputRef}
              accept="image/*"
              className="hidden"
              onChange={handleImageInputChange}
              type="file"
            />
            <Button
              disabled={isUploadingImage}
              onClick={() => fileInputRef.current?.click()}
              size="sm"
              variant="ghost"
              type="button"
              className="hidden h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground md:flex"
            >
              {isUploadingImage ? (
                <Loader2 className="size-3.5 animate-spin mr-2" />
              ) : (
                <ImageUp className="size-3.5 mr-2" />
              )}
              {isUploadingImage ? "..." : t.admin.articleEditor.insertImage}
            </Button>
            <MediaPicker
              disabled={isUploadingImage}
              onSelect={(asset) => {
                const altText =
                  asset.altText || asset.fileName.replace(/\.[^.]+$/u, "");

                insertMarkdownAtCursor(
                  editorName === "html"
                    ? buildImageHtml(asset.url, altText)
                    : buildImageMarkdown(asset.url, altText),
                );
              }}
              triggerClassName="hidden h-7 rounded-md px-2.5 text-[11px] font-medium tracking-normal text-muted-foreground hover:bg-muted hover:text-foreground md:flex"
            />
          </div>

          {/* Center: Mode Switcher */}
          <div className="flex items-center gap-0.5 rounded-md border border-border/70 bg-muted/40 p-0.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setMode("edit")}
              className={cn(
                "h-7 rounded-[5px] px-2.5 text-[11px] font-medium text-muted-foreground",
                mode === "edit" && "bg-card text-foreground hover:bg-card",
              )}
              title={t.common.editor}
            >
              <Edit3 />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setMode("split")}
              className={cn(
                "hidden h-7 rounded-[5px] px-2.5 text-[11px] font-medium text-muted-foreground lg:flex",
                mode === "split" && "bg-card text-foreground hover:bg-card",
              )}
              title={t.common.preview}
            >
              <Layout />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setMode("preview")}
              className={cn(
                "h-7 rounded-[5px] px-2.5 text-[11px] font-medium text-muted-foreground",
                mode === "preview" && "bg-card text-foreground hover:bg-card",
              )}
              title={t.common.preview}
            >
              <Eye />
            </Button>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-1.5">
            {exportHref ? (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-[12px]"
              >
                <a download href={exportHref}>
                  <Download data-icon="inline-start" />
                  <span className="hidden sm:inline">
                    {t.admin.articleExport.exportMarkdown}
                  </span>
                </a>
              </Button>
            ) : null}

            {historyHref ? (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-[12px]"
              >
                <Link href={historyHref}>
                  <History data-icon="inline-start" />
                  <span className="hidden sm:inline">
                    {t.admin.revisionHistory.history}
                  </span>
                </Link>
              </Button>
            ) : null}

            <Drawer direction="right">
              <DrawerTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 px-2.5 text-[12px]">
                  <Settings2 data-icon="inline-start" />
                  <span className="hidden sm:inline">
                    {t.admin.articleEditor.articleSettings}
                  </span>
                </Button>
              </DrawerTrigger>
              <DrawerContent className="w-full border-l border-border/60 bg-card shadow-none sm:max-w-[380px]">
                <DrawerClose asChild>
                  <Button
                    aria-label={t.common.close}
                    className="absolute right-3 top-3 text-muted-foreground"
                    size="icon-sm"
                    variant="ghost"
                  >
                    <X />
                  </Button>
                </DrawerClose>
                <DrawerHeader className="px-5 pb-4 pr-12 pt-6">
                  <DrawerTitle className="text-[16px] font-semibold tracking-[-0.01em]">
                    {t.admin.articleEditor.articleSettings}
                  </DrawerTitle>
                  <DrawerDescription className="text-[12.5px] leading-5">
                    {t.admin.articleEditor.articleSettingsDescription}
                  </DrawerDescription>
                </DrawerHeader>
                <div className="flex max-h-[calc(100dvh-11rem)] flex-col gap-5 overflow-y-auto px-5 pb-8">
                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="drawer-title"
                      className="text-[12px] font-medium text-foreground"
                    >
                      {t.common.title}
                    </Label>
                    <Input
                      id="drawer-title"
                      onChange={(event) => setTitle(event.target.value)}
                      placeholder={t.common.title}
                      value={title}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="drawer-status"
                      className="text-[12px] font-medium text-foreground"
                    >
                      {t.common.status}
                    </Label>
                    <Select
                      onValueChange={(value) => setStatus(value as ArticleStatus)}
                      value={status}
                    >
                      <SelectTrigger id="drawer-status">
                        <SelectValue placeholder={t.common.status} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ArticleStatus.DRAFT}>
                          {t.common.draft}
                        </SelectItem>
                        <SelectItem value={ArticleStatus.PUBLISHED}>
                          {t.common.published}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="drawer-path"
                      className="text-[12px] font-medium text-foreground"
                    >
                      {t.common.path}
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        className="flex-1"
                        id="drawer-path"
                        onChange={(event) => setPath(event.target.value)}
                        placeholder={t.admin.articleEditor.pathPlaceholder}
                        value={path}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => setIsPathPickerOpen(true)}
                        className="size-8 shrink-0"
                        title={t.admin.articleEditor.pathPicker.pickParent}
                      >
                        <FolderOpen />
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="drawer-tags"
                      className="text-[12px] font-medium text-foreground"
                    >
                      {t.common.tags}
                    </Label>
                    <Input
                      id="drawer-tags"
                      onChange={(event) => setTags(event.target.value)}
                      placeholder={t.admin.articleEditor.tagsPlaceholder}
                      value={tags}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="drawer-editor"
                      className="text-[12px] font-medium text-foreground"
                    >
                      {t.common.editor}
                    </Label>
                    <Select onValueChange={setEditorName} value={editorName}>
                      <SelectTrigger id="drawer-editor">
                        <SelectValue
                          placeholder={t.admin.articleEditor.editorPlaceholder}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="markdown">
                          {t.common.markdown}
                        </SelectItem>
                        <SelectItem value="html">{t.common.html}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <Label
                        htmlFor="drawer-description"
                        className="text-[12px] font-medium text-foreground"
                      >
                        {t.admin.articleEditor.summaryLabel}
                      </Label>
                      {summaryAction ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void requestSummary()}
                          disabled={
                            isGeneratingSummary || markdown.trim().length === 0
                          }
                          aria-busy={isGeneratingSummary}
                          className="h-7 px-2 text-[11px]"
                        >
                          {isGeneratingSummary ? (
                            <Loader2 data-icon="inline-start" className="animate-spin" />
                          ) : (
                            <Sparkles data-icon="inline-start" />
                          )}
                          <span>
                            {isGeneratingSummary
                              ? t.admin.articleEditor.summaryGenerating
                              : description.trim()
                                ? t.admin.articleEditor.summaryRegenerate
                                : t.admin.articleEditor.summaryGenerate}
                          </span>
                        </Button>
                      ) : null}
                    </div>
                    <Textarea
                      id="drawer-description"
                      className="min-h-28 resize-none leading-6"
                      maxLength={MAX_SUMMARY_DESCRIPTION_CHARS}
                      onChange={(event) =>
                        handleDescriptionChange(event.target.value)
                      }
                      placeholder={t.admin.articleEditor.descriptionPlaceholder}
                      value={description}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {description.length}/{MAX_SUMMARY_DESCRIPTION_CHARS}
                      </span>
                      {summaryIsAi ? (
                        <Badge variant="secondary">
                          {t.admin.articleEditor.summaryAiBadge}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-[11.5px] leading-4 text-muted-foreground">
                      {t.admin.articleEditor.summaryHint}
                    </p>
                    {isConfirmingSummaryOverwrite ? (
                      <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-[12px]">
                        <p className="text-muted-foreground">
                          {t.admin.articleEditor.summaryOverwritePrompt}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => void requestSummary(true)}
                            disabled={isGeneratingSummary}
                          >
                            {t.admin.articleEditor.summaryOverwriteConfirm}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setIsConfirmingSummaryOverwrite(false)
                            }
                            disabled={isGeneratingSummary}
                          >
                            {t.admin.articleEditor.summaryCancel}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                    {summaryError ? (
                      <p
                        role="alert"
                        className="flex items-start gap-1.5 text-[12px] text-destructive"
                      >
                        <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                        <span>{summaryError}</span>
                      </p>
                    ) : null}
                    {summaryAction ? (
                      <p className="text-[11.5px] leading-4 text-muted-foreground">
                        {t.admin.articleEditor.summaryPrivacyHint}
                      </p>
                    ) : null}
                  </div>
                </div>
              </DrawerContent>
            </Drawer>

            <SubmitButton className="h-8 px-4 text-[12px] font-medium">
              {submitLabel}
            </SubmitButton>
          </div>
        </div>

        {pendingDraft ? (
          <EditorNotice tone="info">
            <span className="min-w-0 flex-1">
              {formatTemplate(t.admin.articleEditor.draftFound, {
                time: formatDateTime(locale, new Date(pendingDraft.savedAt)),
              })}
            </span>
            <Button onClick={() => restoreDraft(pendingDraft)} size="sm" type="button">
              {t.admin.articleEditor.draftRestore}
            </Button>
            <Button onClick={discardPendingDraft} size="sm" type="button" variant="ghost">
              {t.admin.articleEditor.draftDiscard}
            </Button>
          </EditorNotice>
        ) : null}

        {state.error ? (
          <EditorNotice tone="error">
            <AlertCircle className="size-4 shrink-0 text-destructive" />
            <span className="min-w-0 flex-1">
              {state.error}
              {state.conflict ? ` ${t.admin.articleEditor.conflictHint}` : null}
            </span>
            {state.conflict && historyHref ? (
              <Button asChild size="sm" variant="ghost">
                <a href={historyHref} rel="noreferrer" target="_blank">
                  {t.admin.articleEditor.conflictReview}
                </a>
              </Button>
            ) : null}
            {state.conflict ? (
              <Button name="overwrite" size="sm" type="submit" value="1" variant="outline">
                {t.admin.articleEditor.conflictOverwrite}
              </Button>
            ) : null}
          </EditorNotice>
        ) : null}

        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-2 lg:divide-x lg:divide-border/60">
          {/* Markdown Editor Side */}
          <div className={cn(
            "flex flex-col min-h-0",
            mode === "preview" && "hidden",
            mode === "edit" && "lg:col-span-2"
          )}>
            <div className="flex-1 flex flex-col min-h-0">
                <div className="flex-1 min-h-0">
                  {isMonacoMounted ? (
                    <Editor
                      defaultLanguage={isHtmlEditor ? "html" : "markdown"}
                      defaultValue={markdown}
                      onChange={(value) => setMarkdown(value ?? "")}
                      onMount={(editor) => {
                        monacoEditorRef.current = editor;

                        if (!isHtmlEditor) {
                          editor.onDidScrollChange(() => {
                            if (modeRef.current !== "split" || isSyncingRef.current) return;
                            isSyncingRef.current = true;
                            syncEditorToPreview();
                            window.requestAnimationFrame(() => {
                              window.requestAnimationFrame(() => {
                                isSyncingRef.current = false;
                              });
                            });
                          });
                        }

                        editor.getContainerDomNode()?.addEventListener("paste", (e) => {
                          handleMarkdownPaste(e as unknown as ClipboardEvent<HTMLTextAreaElement>);
                        });
                      }}
                      theme={resolvedTheme === "dark" ? "vs-dark" : "light"}
                      options={{
                        wordWrap: "on",
                        minimap: { enabled: false },
                        lineNumbers: "on",
                        scrollBeyondLastLine: false,
                        automaticLayout: true,
                        fontSize: 13,
                        lineHeight: 22,
                        fontFamily: '"SFMono-Regular", ui-monospace, Menlo, Monaco, Consolas, monospace',
                        renderWhitespace: "selection",
                        padding: { top: 16, bottom: 16 },
                        lineNumbersMinChars: 3,
                        glyphMargin: false,
                        folding: true,
                        lineDecorationsWidth: 0,
                        scrollbar: {
                          verticalScrollbarSize: 8,
                          horizontalScrollbarSize: 8,
                        },
                      }}
                      loading={monacoLoading}
                    />
                  ) : (
                    monacoLoading
                  )}
                </div>
                <div className="flex shrink-0 items-center justify-between gap-4 border-t border-border/60 px-4 py-2">
                  <p className="truncate text-[11px] text-muted-foreground">
                    {isHtmlEditor
                      ? t.admin.articleEditor.htmlImageUploadHint
                      : t.admin.articleEditor.imageUploadHint}
                  </p>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground/70">
                    {markdown.length} chars
                  </span>
                </div>
              </div>
            </div>

            {/* Preview Side */}
            <div 
              ref={previewContainerRef}
              onScroll={isHtmlEditor ? undefined : handlePreviewScroll}
              className={cn(
                "relative flex min-h-0 flex-col overflow-auto bg-muted/20",
                mode === "edit" && "hidden",
                mode === "preview" && "lg:col-span-2"
              )}
            >
            {isHtmlEditor ? (
              <HtmlPreview
                html={markdown || "<p class=\"text-zinc-400\">Nothing to preview yet.</p>"}
                className="w-full h-full border-0"
              />
            ) : (
              <div className="flex-1 p-6 lg:p-10">
                <div className="max-w-3xl mx-auto">
                  <div className="mb-10 border-b border-border/60 pb-6">
                    <h1 className="mb-3 text-[30px] font-semibold leading-tight tracking-[-0.02em]">{title || t.common.title}</h1>
                    {description && (
                      <p className="text-[15px] leading-6 text-muted-foreground">{description}</p>
                    )}
                    {tags.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-6">
                        {tags.split(",").map(tag => tag.trim()).filter(Boolean).map(tag => (
                          <span key={tag} className="rounded-md bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <MarkdownRenderer
                    includeSourceLines
                    linkToSectionLabel={t.common.linkToSection}
                    markdown={markdown || t.admin.articleEditor.previewFallback}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <PathPicker
        open={isPathPickerOpen}
        onOpenChange={setIsPathPickerOpen}
        onSelect={handlePathSelect}
        currentPath={path.split("/").slice(0, -1).join("/")}
      />

      <Dialog
        onOpenChange={(open) => {
          if (!isPreviewingPath) {
            setIsPathConfirmOpen(open);
          }
        }}
        open={isPathConfirmOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t.admin.pathChange.previewTitle}</DialogTitle>
            <DialogDescription>
              {t.admin.pathChange.previewDescription}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3 text-[12.5px]">
            <div className="flex flex-col gap-1 rounded-md border border-border/60 bg-muted/30 px-3 py-2">
              <p className="text-muted-foreground">
                {t.admin.pathChange.currentPath}:{" "}
                <span className="font-mono text-foreground">
                  /{initialValues?.path}
                </span>
              </p>
              <p className="text-muted-foreground">
                {t.admin.pathChange.nextPath}:{" "}
                <span className="font-mono text-foreground">
                  /{pathPreview?.nextPath ?? path.trim()}
                </span>
              </p>
            </div>

            {isPreviewingPath ? (
              <p className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                {t.admin.pathChange.previewing}
              </p>
            ) : null}

            {pathPreviewError ? (
              <p className="text-destructive" role="alert">
                {pathPreviewError}
                {pathPreview?.conflictPath ? (
                  <span className="block font-mono text-[11.5px] opacity-80">
                    {formatTemplate(t.admin.pathChange.conflictAt, {
                      path: pathPreview.conflictPath,
                    })}
                  </span>
                ) : null}
              </p>
            ) : null}

            {pathPreview?.status === "ok" ? (
              <ul className="flex flex-col gap-1 text-muted-foreground">
                <li>
                  {formatTemplate(t.admin.pathChange.affectedPages, {
                    count: pathPreview.movedCount,
                    published: pathPreview.publishedCount,
                  })}
                </li>
                <li>
                  {formatTemplate(t.admin.pathChange.redirectsCreated, {
                    count: pathPreview.redirectCount,
                  })}
                </li>
                <li>
                  {pathPreview.linkCount > 0
                    ? formatTemplate(t.admin.pathChange.linkUpdates, {
                        articles: pathPreview.linkArticleCount,
                        links: pathPreview.linkCount,
                      })
                    : t.admin.pathChange.noLinkUpdates}
                </li>
              </ul>
            ) : null}

            {pathPreview?.status === "ok" ? (
              <label className="flex items-start gap-2 rounded-md border border-border/60 px-3 py-2">
                <input
                  checked={rewriteLinks}
                  className="mt-0.5 size-3.5 accent-foreground"
                  onChange={(event) => setRewriteLinks(event.target.checked)}
                  type="checkbox"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-foreground">
                    {t.admin.pathChange.linkRewriteLabel}
                  </span>
                  <span className="text-[11.5px] text-muted-foreground">
                    {t.admin.pathChange.linkRewriteHint}
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              disabled={isPreviewingPath}
              onClick={() => setIsPathConfirmOpen(false)}
              type="button"
              variant="outline"
            >
              {t.admin.pathChange.cancel}
            </Button>
            <Button
              disabled={
                isPreviewingPath ||
                !pathPreview ||
                pathPreview.status !== "ok"
              }
              onClick={handlePathConfirm}
              type="button"
            >
              {t.admin.pathChange.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  );
}

function EditorNotice({
  children,
  tone,
}: {
  children: ReactNode;
  tone: "error" | "info";
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 text-[12.5px]",
        tone === "error"
          ? "border-destructive/30 bg-destructive/5 text-destructive"
          : "border-border/60 bg-muted/40 text-foreground",
      )}
      role={tone === "error" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
