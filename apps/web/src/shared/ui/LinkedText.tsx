// A text as its author typed it, line breaks kept, its web addresses made into links that open in a
// new tab (shared/lib/links.ts). The text itself is never read as HTML.
import { linkParts } from "../lib/links";

export function LinkedText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <p className={`whitespace-pre-line break-words ${className}`}>
      {linkParts(text).map((part, i) =>
        part.href ? (
          <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="text-link break-all">
            {part.text}
          </a>
        ) : (
          part.text
        ),
      )}
    </p>
  );
}
