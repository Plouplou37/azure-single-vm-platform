"use client";
// A document drawn by the page itself: a PDF page by page through PDF.js (Mozilla's PDF reader,
// the one in Firefox), an image as it is. Never the browser's own PDF viewer, never the file
// opened as a page of the site: the bytes are fetched (GET /api/documents/:id?preview=1, recorded
// as a preview) and drawn on a canvas. PDF.js runs no script of the PDF; XFA forms are off.
// PDF.js (about 1 MB) loads at the first preview only.
import { useEffect, useRef, useState } from "react";
import { IoChevronBack, IoChevronForward } from "react-icons/io5";
import { errorMessage } from "@/shared/lib";
import { Alert, Spinner } from "@/shared/ui";
import { useImageUrl } from "./useImageUrl";

type PdfDocument = import("pdfjs-dist").PDFDocumentProxy;
type RenderTask = import("pdfjs-dist").RenderTask;

// PDF.js parses the file in its own worker, away from the page: its ready-made, self-contained
// worker file, copied by Next.js among the site's static files (a hashed name, cached long)
async function loadPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  }
  return pdfjs;
}

async function fetchPreview(id: number): Promise<{ ok: true; bytes: ArrayBuffer } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/documents/${id}?preview=1`);
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      return { ok: false, error: String(body?.error ?? "unknown") };
    }
    return { ok: true, bytes: await res.arrayBuffer() };
  } catch {
    return { ok: false, error: "network" };
  }
}

function ImagePreview({ id, name, contentType }: { id: number; name: string; contentType: string }) {
  const { src, error } = useImageUrl(id, contentType);
  if (error) return <Alert>{errorMessage(error)}</Alert>;
  if (!src) return <Spinner className="mx-auto my-6 h-6 w-6" />;
  return <img src={src} alt={name} className="max-w-full rounded border bg-white" />;
}

function PdfPreview({ id }: { id: number }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PdfDocument | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [drawing, setDrawing] = useState(true);

  // The file, read once
  useEffect(() => {
    let live = true;
    let loaded: PdfDocument | null = null;
    setPdf(null);
    setPage(1);
    setError("");
    void (async () => {
      const r = await fetchPreview(id);
      if (!live) return;
      if (!r.ok) return setError(errorMessage(r.error));
      try {
        const pdfjs = await loadPdfJs();
        loaded = await pdfjs.getDocument({ data: new Uint8Array(r.bytes), enableXfa: false, useWasm: false }).promise;
        if (live) setPdf(loaded);
        else void loaded.loadingTask.destroy();
      } catch {
        if (live) setError("Aperçu impossible : le fichier n'est pas un PDF lisible. Téléchargez-le.");
      }
    })();
    return () => {
      live = false;
      void loaded?.loadingTask.destroy();
    };
  }, [id]);

  // The current page, at the width of the panel (sharp on high-density screens)
  useEffect(() => {
    if (!pdf || !canvas.current || !box.current) return;
    let task: RenderTask | null = null;
    let live = true;
    setDrawing(true);
    void (async () => {
      const p = await pdf.getPage(page);
      if (!live || !canvas.current || !box.current) return;
      const width = box.current.clientWidth;
      const ratio = window.devicePixelRatio || 1;
      const viewport = p.getViewport({ scale: (width / p.getViewport({ scale: 1 }).width) * ratio });
      canvas.current.width = Math.floor(viewport.width);
      canvas.current.height = Math.floor(viewport.height);
      canvas.current.style.width = `${width}px`;
      canvas.current.style.height = `${Math.floor(viewport.height / ratio)}px`;
      task = p.render({ canvas: canvas.current, viewport });
      try {
        await task.promise;
      } catch {
        // cancelled: another page was asked for
      }
      if (live) setDrawing(false);
    })();
    return () => {
      live = false;
      task?.cancel();
    };
  }, [pdf, page]);

  if (error) return <Alert>{error}</Alert>;
  return (
    <div className="flex flex-col gap-2">
      <div ref={box} className="relative w-full overflow-hidden rounded border bg-white">
        <canvas ref={canvas} className="block" aria-label={pdf ? `Page ${page} sur ${pdf.numPages}` : "Chargement du PDF"} />
        {(drawing || !pdf) && (
          <div className="absolute inset-0 flex min-h-40 items-center justify-center bg-white/60">
            <Spinner className="h-6 w-6" />
          </div>
        )}
      </div>
      {pdf && pdf.numPages > 1 && (
        <div className="flex items-center justify-between text-xs text-content-secondary">
          <button
            type="button"
            onClick={() => setPage((n) => Math.max(1, n - 1))}
            disabled={page === 1}
            aria-label="Page précédente"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border disabled:opacity-40"
          >
            <IoChevronBack className="h-4 w-4" aria-hidden />
          </button>
          <span className="tabular-nums">
            Page {page} / {pdf.numPages}
          </span>
          <button
            type="button"
            onClick={() => setPage((n) => Math.min(pdf.numPages, n + 1))}
            disabled={page === pdf.numPages}
            aria-label="Page suivante"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border disabled:opacity-40"
          >
            <IoChevronForward className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}

export function DocumentPreview({ id, name, contentType }: { id: number; name: string; contentType: string }) {
  return contentType === "application/pdf" ? <PdfPreview id={id} /> : <ImagePreview id={id} name={name} contentType={contentType} />;
}
