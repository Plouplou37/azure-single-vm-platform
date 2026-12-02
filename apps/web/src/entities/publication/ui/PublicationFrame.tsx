"use client";
// The HTML content of a publication, in a sandboxed frame: no script (no allow-scripts), no form
// (no allow-forms), no navigation of the page around it, and the Content-Security-Policy of
// frameDocument. The HTML comes from the API as JSON and is written in srcdoc: it is never served
// as a page of the site, so it can never run with the reader's session.
// allow-same-origin without allow-scripts lets this page measure the content to size the frame,
// and gives the content nothing it could use. allow-popups(-to-escape-sandbox): its links open in
// a normal new tab.
import { useCallback, useEffect, useRef, useState } from "react";
import { frameDocument } from "../model/frame";

export function PublicationFrame({ html, title }: { html: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(240);

  const measure = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (doc?.documentElement) setHeight(Math.max(120, doc.documentElement.scrollHeight));
  }, []);

  // Follows the content's own changes of size (images loading, a narrower screen)
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let observer: ResizeObserver | null = null;
    const start = () => {
      measure();
      observer?.disconnect();
      const root = element.contentDocument?.documentElement;
      if (root && typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure);
        observer.observe(root);
      }
    };
    element.addEventListener("load", start);
    window.addEventListener("resize", measure);
    return () => {
      element.removeEventListener("load", start);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [measure, html]);

  return (
    <iframe
      ref={frame}
      title={title}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      srcDoc={frameDocument(html)}
      style={{ height }}
      className="block w-full border-0 bg-white"
    />
  );
}
