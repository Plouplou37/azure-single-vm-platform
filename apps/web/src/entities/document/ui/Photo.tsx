"use client";
// The photos of a publication (its images), as on a social network: the first one as the cover of
// its card, all of them as a gallery in it, each opening full size on a click. Drawn from their
// bytes, fetched by the page (useImageUrl).
import { useState } from "react";
import { IoImageOutline } from "react-icons/io5";
import { errorMessage } from "@/shared/lib";
import { Dialog } from "@/shared/ui";
import type { Attachment } from "../model/types";
import { useImageUrl } from "./useImageUrl";

// One photo, filling its box (cropped to it), or whole (`fit`)
export function Photo({ photo, fit = false, className = "" }: { photo: Pick<Attachment, "id" | "name" | "contentType">; fit?: boolean; className?: string }) {
  const { src, error } = useImageUrl(photo.id, photo.contentType);
  if (!src) {
    const text = error ? errorMessage(error) : "Chargement de la photo";
    return (
      <div className={`flex items-center justify-center bg-surface-bg text-content-muted ${className}`} title={error ? text : undefined}>
        <IoImageOutline className={`h-6 w-6 ${error ? "" : "animate-pulse"}`} aria-hidden />
        <span className="sr-only">{text}</span>
      </div>
    );
  }
  return <img src={src} alt={photo.name} className={`${fit ? "object-contain" : "object-cover"} ${className}`} />;
}

// The cover of a card: its first photo, and how many more
export function PhotoCover({ photos, className = "" }: { photos: Attachment[]; className?: string }) {
  const [first] = photos;
  if (!first) return null;
  return (
    <div className={`relative overflow-hidden ${className}`}>
      <Photo photo={first} className="h-full w-full" />
      {photos.length > 1 && (
        <span className="absolute bottom-2 right-2 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white">
          +{photos.length - 1} photo{photos.length > 2 ? "s" : ""}
        </span>
      )}
    </div>
  );
}

// All the photos of a publication: one alone, whole and wide; more, in two columns (the first one
// across both when their number is odd), cropped to the same shape. A click opens one full size.
export function PhotoGallery({ photos }: { photos: Attachment[] }) {
  const [open, setOpen] = useState<Attachment | null>(null);
  if (photos.length === 0) return null;
  const single = photos.length === 1;
  return (
    <>
      <ul className="grid grid-cols-2 gap-1.5 overflow-hidden rounded-lg" aria-label="Photos">
        {photos.map((p, i) => (
          <li key={p.id} className={single || (photos.length % 2 === 1 && i === 0) ? "col-span-2" : ""}>
            <button type="button" onClick={() => setOpen(p)} className="block w-full" aria-label={`Agrandir la photo ${p.name}`}>
              <Photo photo={p} fit={single} className={`w-full bg-surface-bg ${single ? "max-h-[32rem]" : "aspect-[4/3]"}`} />
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={open !== null} onClose={() => setOpen(null)} title={open?.name ?? ""} width="xl">
        {open && <Photo photo={open} fit className="max-h-[75dvh] w-full" />}
      </Dialog>
    </>
  );
}
