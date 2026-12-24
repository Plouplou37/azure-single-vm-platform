import { test } from "node:test";
import assert from "node:assert/strict";
import { linkParts } from "./links.ts";

test("a text's web addresses become links, the punctuation after them does not", () => {
  assert.deepEqual(linkParts("Voir https://www.amf-france.org/fr. Merci"), [
    { text: "Voir " },
    { text: "https://www.amf-france.org/fr", href: "https://www.amf-france.org/fr" },
    { text: ". Merci" },
  ]);
  assert.deepEqual(linkParts("Sans lien"), [{ text: "Sans lien" }]);
  assert.deepEqual(linkParts("(http://a.fr/x)"), [{ text: "(" }, { text: "http://a.fr/x", href: "http://a.fr/x" }, { text: ")" }]);
});

test("only http and https: no javascript: nor any other scheme", () => {
  assert.deepEqual(linkParts("javascript:alert(1) data:text/html,x ftp://a"), [{ text: "javascript:alert(1) data:text/html,x ftp://a" }]);
});
