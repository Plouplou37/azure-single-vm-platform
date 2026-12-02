import { test } from "node:test";
import assert from "node:assert/strict";
import { forwardedHeaders } from "./forward.ts";

test("a page loaded as an image passes its Fetch Metadata on to the API, with the cookie", () => {
  const incoming = new Headers({ cookie: "__Host-session=abc", "sec-fetch-dest": "image", "sec-fetch-site": "same-origin", "user-agent": "x" });
  assert.deepEqual(forwardedHeaders(incoming), { cookie: "__Host-session=abc", "sec-fetch-dest": "image", "sec-fetch-site": "same-origin" });
});

test("a page opened by a link keeps the same headers; without Fetch Metadata, only the cookie", () => {
  const link = new Headers({ cookie: "c=1", "sec-fetch-dest": "document", "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" });
  assert.deepEqual(forwardedHeaders(link), { cookie: "c=1", "sec-fetch-dest": "document", "sec-fetch-site": "cross-site" });
  assert.deepEqual(forwardedHeaders(new Headers()), { cookie: "" });
});
