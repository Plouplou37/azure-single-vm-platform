// The HTML content of a publication, made into the document of its sandboxed frame.
//
// Two locks, either of which is enough on its own:
// - the frame's sandbox (PublicationFrame): no script, no form, no top-level navigation, ever;
// - this Content-Security-Policy, written first in the document: nothing is fetched from the
//   network. Inline styles, and images and fonts embedded in the HTML itself (data:) only: no
//   script, frame, object, font, stylesheet or image from elsewhere, no form target, no <base> of
//   its own. An image from an address would make every reader's browser call that address: a
//   page of the platform, with the reader's session, or another site, which would learn who reads
//   what and when (a tracking pixel).
// Links open in a new tab (base target), without telling the other site where they come from.
// The styles make it fit the width of a phone.
export const FRAME_CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";

// Whether the HTML holds an image the frame will not show: its src is an address (a site, or a
// file next to the .html, as Word saves them) instead of the image itself (data:). The form warns
// the author; the frame refuses it anyway.
const LINKED_IMAGE = /<img\b[^>]*?\ssrc\s*=(?!\s*["']?\s*data:)/i;
export const hasLinkedImages = (html: string): boolean => LINKED_IMAGE.test(html);

const HEAD = [
  '<meta charset="utf-8">',
  `<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">`,
  '<meta name="referrer" content="no-referrer">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<base target="_blank">',
  "<style>",
  "html{color-scheme:light}",
  "body{margin:0;padding:0;font-family:Roboto,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1f2a44;overflow-wrap:anywhere}",
  "img,video{max-width:100%;height:auto}",
  "table{max-width:100%}",
  "a{color:#3ea0d9}",
  "</style>",
].join("");

// Written before the content: a <meta> before <html> is placed in its <head> by the browser,
// whatever the content brings (its own <html>, <head>, or a bare fragment)
export function frameDocument(html: string): string {
  return `<!doctype html>${HEAD}${html}`;
}
