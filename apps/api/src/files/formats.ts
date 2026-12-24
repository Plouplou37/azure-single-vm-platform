// What a file may be: its format comes from its extension, and its first bytes must match it
// (a renamed .exe is refused before the antivirus even sees it). Pure: tested on its own.

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB per document
export const HEAD_BYTES = 512; // the first bytes kept to check the format

const starts = (head: Buffer, bytes: number[]) => head.length >= bytes.length && head.subarray(0, bytes.length).equals(Buffer.from(bytes));
const ZIP = (h: Buffer) => starts(h, [0x50, 0x4b, 0x03, 0x04]); // Word, Excel, PowerPoint (2007 and later) are zip files
const JPEG = (h: Buffer) => starts(h, [0xff, 0xd8, 0xff]);
const PNG = (h: Buffer) => starts(h, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF = (h: Buffer) => h.subarray(0, 5).toString("latin1") === "%PDF-";
// Text: no NUL byte (binary files have plenty; UTF-16 files are refused too)
const TEXT = (h: Buffer) => !h.includes(0);

export type Format = { mime: string; looksRight: (head: Buffer) => boolean };

// Office's older formats (.doc, .xls, .ppt) and those with macros (.docm, .xlsm) are not accepted
export const FORMATS: Record<string, Format> = {
  pdf: { mime: "application/pdf", looksRight: PDF },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", looksRight: ZIP },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", looksRight: ZIP },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", looksRight: ZIP },
  csv: { mime: "text/csv", looksRight: TEXT },
  jpg: { mime: "image/jpeg", looksRight: JPEG },
  jpeg: { mime: "image/jpeg", looksRight: JPEG },
  png: { mime: "image/png", looksRight: PNG },
};

// The format of a file name, or null when its extension is not accepted
export function formatOf(name: string): Format | null {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  return Object.hasOwn(FORMATS, extension) ? FORMATS[extension]! : null;
}

// The file name as shown to users and offered when downloading: no folder, no control or
// reserved character, 200 characters at most (the extension kept). null when nothing is left.
export function cleanFileName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const base = (raw.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f"<>|?*:]/g, "_").replace(/\s+/g, " ").trim();
  if (!base || base === "." || base === "..") return null;
  if (base.length <= 200) return base;
  const dot = base.lastIndexOf(".");
  const extension = dot > 0 && base.length - dot <= 10 ? base.slice(dot) : "";
  return base.slice(0, 200 - extension.length) + extension;
}

// Content-Disposition for a download: the name in plain ASCII, and in full (accents included)
// as RFC 5987 asks. Never inline: the browser saves the file, it does not open it in the site.
export function attachmentHeader(name: string): string {
  const ascii = name.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "_") || "document";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
