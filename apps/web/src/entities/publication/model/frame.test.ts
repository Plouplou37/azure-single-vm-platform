import { test } from "node:test";
import assert from "node:assert/strict";
import { FRAME_CSP, frameDocument, hasLinkedImages } from "./frame.ts";

test("the frame's policy comes first, before anything the content brings", () => {
  const doc = frameDocument('<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"></head><body>x</body></html>');
  const policy = doc.indexOf(`<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">`);
  assert.ok(policy > 0 && policy < doc.indexOf("<html>"));
  assert.ok(doc.startsWith("<!doctype html>"));
});

test("the policy loads no script, frame, form target or base of its own; images embedded only", () => {
  assert.match(FRAME_CSP, /default-src 'none'/);
  assert.match(FRAME_CSP, /base-uri 'none'/);
  assert.match(FRAME_CSP, /form-action 'none'/);
  assert.doesNotMatch(FRAME_CSP, /script-src|unsafe-eval/);
  // Nothing from an address: neither the platform's own pages (with the reader's session) nor
  // another site (a tracking pixel)
  assert.match(FRAME_CSP, /img-src data:;/);
  assert.doesNotMatch(FRAME_CSP, /https:|http:|'self'|\*/);
});

test("an image given by an address is found, an embedded one is not", () => {
  assert.equal(hasLinkedImages("<p>Texte seul</p>"), false);
  assert.equal(hasLinkedImages('<img src="data:image/png;base64,iVBOR" alt="graphique">'), false);
  assert.equal(hasLinkedImages("<IMG SRC = 'DATA:image/png;base64,iVBOR'>"), false);
  assert.equal(hasLinkedImages('<img data-src="https://example.org/a.png" src="data:image/png;base64,iVBOR">'), false);
  assert.equal(hasLinkedImages('<img alt="logo" src="https://example.org/logo.png">'), true);
  assert.equal(hasLinkedImages("<img src=Lettre_fichiers/image001.png>"), true); // Word's "Web page"
  assert.equal(hasLinkedImages('<img src="data:image/png;base64,iVBOR"><img src="/fonds/12">'), true);
});

test("links open in a new tab, without telling the other site where they come from", () => {
  const doc = frameDocument("<a href='https://example.org'>lien</a>");
  assert.match(doc, /<base target="_blank">/);
  assert.match(doc, /<meta name="referrer" content="no-referrer">/);
  assert.ok(doc.endsWith("<a href='https://example.org'>lien</a>"));
});
