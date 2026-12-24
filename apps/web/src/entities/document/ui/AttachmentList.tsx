// The documents of a message: each one downloads (never opens inside the site)
import { IoDocumentAttachOutline, IoDownloadOutline } from "react-icons/io5";
import { type Attachment, formatSize } from "../model/types";

export function AttachmentList({ documents }: { documents: Attachment[] }) {
  if (documents.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Pièces jointes">
      {documents.map((d) => (
        <li key={d.id}>
          <a
            href={`/api/documents/${d.id}`}
            download
            className="group flex min-h-10 items-center gap-2 rounded-md border bg-surface px-2.5 py-1.5 text-sm transition-colors hover:border-bleu-atlantis/60"
          >
            <IoDocumentAttachOutline className="h-4 w-4 shrink-0 text-content-secondary" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{d.name}</span>
            <span className="shrink-0 text-xs tabular-nums text-content-muted">{formatSize(d.size)}</span>
            <IoDownloadOutline className="h-4 w-4 shrink-0 text-content-secondary group-hover:text-bleu-atlantis" aria-label="Télécharger" />
          </a>
        </li>
      ))}
    </ul>
  );
}
