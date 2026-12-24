// A document attached to a message, as the API returns it, and the upload rules the API applies
// (checked here first, to answer at once; the API checks everything again, antivirus included).

export type Attachment = { id: number; name: string; contentType: string; size: number };

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10; // per message
export const EXTENSIONS = ["pdf", "docx", "xlsx", "pptx", "csv", "jpg", "jpeg", "png"];
export const ACCEPT = EXTENSIONS.map((e) => `.${e}`).join(",");
export const FORMATS_TEXT = "PDF, Word, Excel, PowerPoint, CSV, JPG ou PNG, 50 Mo au plus";

// The problem with a file before sending it, or null
export function fileProblem(file: { name: string; size: number }): string | null {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "";
  if (!EXTENSIONS.includes(extension)) return `Format non accepté : ${FORMATS_TEXT}.`;
  if (file.size > MAX_FILE_BYTES) return "Fichier trop lourd : 50 Mo au plus.";
  if (file.size === 0) return "Fichier vide.";
  return null;
}

// A publication's photos: its images, shown in it (the API's PHOTO_TYPES)
export const PHOTO_TYPES = ["image/jpeg", "image/png"];
export const isPhoto = (d: { contentType: string }) => PHOTO_TYPES.includes(d.contentType);
// A file chosen on the computer that will be a photo
export const isPhotoFile = (name: string) => /\.(jpe?g|png)$/i.test(name);

// The types the site draws as a preview (PDF through PDF.js, images); the others download only
export const PREVIEWABLE = ["application/pdf", "image/png", "image/jpeg"];
export const PREVIEW_MAX_BYTES = 25 * 1024 * 1024; // beyond: too heavy to draw in a side panel
export const isPreviewable = (d: { contentType: string; size: number }) => PREVIEWABLE.includes(d.contentType) && d.size <= PREVIEW_MAX_BYTES;

// What kind of file it is, in a word, from its type as the API recorded it
const KINDS: [prefix: string, label: string][] = [
  ["application/pdf", "PDF"],
  ["application/vnd.openxmlformats-officedocument.wordprocessingml", "Word"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml", "Excel"],
  ["application/vnd.openxmlformats-officedocument.presentationml", "PowerPoint"],
  ["text/csv", "CSV"],
  ["image/", "Image"],
];
export function documentKind(contentType: string): string {
  return KINDS.find(([prefix]) => contentType.startsWith(prefix))?.[1] ?? "Fichier";
}

// 1,2 Mo · 340 Ko
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;
}
