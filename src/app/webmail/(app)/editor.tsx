"use client";

import { useRef, type RefObject } from "react";

/** Pictures pasted or dropped into the text are made smaller (longest side) before they go inside the email. */
const MAX_SIDE = 1600;

/** Reads a picture and returns it as a data: address, scaled down to MAX_SIDE. */
export async function pictureDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    // Screenshots and logos stay sharp as PNG; photos are smaller as JPEG.
    const png = file.type === "image/png" || file.type === "image/gif";
    if (!png) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    const asPng = png ? canvas.toDataURL("image/png") : "";
    const asJpeg = canvas.toDataURL("image/jpeg", 0.85);
    return asPng && asPng.length < asJpeg.length * 2 ? asPng : asJpeg;
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Tool = { label: string; title: string; run: (el: HTMLDivElement) => void; icon: string };

const exec = (cmd: string, value?: string) => document.execCommand(cmd, false, value);

const TOOLS: Tool[] = [
  { label: "Bold", title: "Bold (Ctrl+B)", run: () => exec("bold"), icon: "M7 5h6a3.5 3.5 0 010 7H7zm0 7h7a3.5 3.5 0 010 7H7z" },
  { label: "Italic", title: "Italic (Ctrl+I)", run: () => exec("italic"), icon: "M11 5h6M7 19h6M14 5l-4 14" },
  { label: "Underline", title: "Underline (Ctrl+U)", run: () => exec("underline"), icon: "M7 4v7a5 5 0 0010 0V4M5 20h14" },
  { label: "Bulleted list", title: "Bulleted list", run: () => exec("insertUnorderedList"), icon: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" },
  { label: "Numbered list", title: "Numbered list", run: () => exec("insertOrderedList"), icon: "M10 6h10M10 12h10M10 18h10M4 5h1v4M4 9h2M4 14.5a1 1 0 012 0c0 1-2 1.5-2 3h2" },
  { label: "Quote", title: "Quote", run: () => exec("formatBlock", "blockquote"), icon: "M7 7h4v4H8a1 1 0 00-1 1v5M14 7h4v4h-3a1 1 0 00-1 1v5" },
  {
    label: "Link",
    title: "Link",
    run: () => {
      const url = window.prompt("Link address (https://…)");
      if (!url) return;
      const href = /^(https?:|mailto:|tel:)/i.test(url) ? url : `https://${url}`;
      if (window.getSelection()?.isCollapsed) exec("insertHTML", `<a href="${href.replace(/"/g, "&quot;")}">${href.replace(/</g, "&lt;")}</a>`);
      else exec("createLink", href);
    },
    icon: "M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1",
  },
  { label: "Clear formatting", title: "Clear formatting", run: () => exec("removeFormat"), icon: "M6 6h10M11 6l-3 12M4 20L20 4" },
];

/**
 * A box for writing formatted email text. Pasted or dropped pictures go into the text (made smaller); other
 * dropped files are handed to `onFiles` (attachments).
 */
export function RichEditor({
  initialHtml,
  editorRef,
  onChange,
  onFiles,
  label,
  minHeight = "50dvh",
  autoFocus,
  extraTools,
  grow = false,
}: {
  initialHtml: string;
  editorRef: RefObject<HTMLDivElement | null>;
  onChange?: () => void;
  onFiles?: (files: File[]) => void;
  label: string;
  minHeight?: string;
  autoFocus?: boolean;
  extraTools?: React.ReactNode;
  /** Fill the space left (the compose screen), so a tap anywhere below the text starts typing. */
  grow?: boolean;
}) {
  const started = useRef(false);

  async function insertPictures(files: File[]) {
    for (const file of files) {
      try {
        const src = await pictureDataUrl(file);
        editorRef.current?.focus();
        exec("insertHTML", `<img src="${src}" alt="" style="max-width:100%">`);
      } catch {
        // A picture that can't be read is skipped.
      }
    }
    onChange?.();
  }

  function take(files: File[]) {
    const pictures = files.filter((f) => /^image\/(png|jpe?g|gif|webp)$/i.test(f.type));
    const others = files.filter((f) => !pictures.includes(f));
    if (pictures.length) void insertPictures(pictures);
    if (others.length) onFiles?.(others);
  }

  return (
    <div className={grow ? "flex flex-1 flex-col" : "flex flex-col"}>
      <div
        role="toolbar"
        aria-label="Formatting"
        className={`flex flex-wrap items-center gap-0.5 border-b border-zinc-100 bg-white px-2 py-1 md:px-4 ${grow ? "sticky top-0 z-10" : ""}`}
      >
        {TOOLS.map((t) => (
          <button
            key={t.label}
            type="button"
            title={t.title}
            aria-label={t.label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (!editorRef.current) return;
              editorRef.current.focus();
              t.run(editorRef.current);
              onChange?.();
            }}
            className="grid size-8 place-items-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden>
              <path d={t.icon} />
            </svg>
          </button>
        ))}
        {extraTools}
      </div>
      <div
        ref={(el) => {
          editorRef.current = el;
          if (el && !started.current) {
            started.current = true;
            el.innerHTML = initialHtml;
            if (autoFocus) {
              el.focus();
              const range = document.createRange();
              range.setStart(el, 0);
              range.collapse(true);
              window.getSelection()?.removeAllRanges();
              window.getSelection()?.addRange(range);
            }
          }
        }}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        onInput={() => onChange?.()}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files ?? []);
          if (files.length) {
            e.preventDefault();
            take(files);
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          const files = Array.from(e.dataTransfer.files ?? []);
          if (!files.length) return;
          e.preventDefault();
          take(files);
        }}
        style={{ minHeight }}
        className="mail-editor w-full flex-1 overflow-x-auto px-4 py-4 text-sm leading-6 text-zinc-900 outline-none md:px-6"
      />
    </div>
  );
}
