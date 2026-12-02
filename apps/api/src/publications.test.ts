import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedActions, cleanHtml, emailDecision, excerpt, LIMITS, parseDraft, parseTarget, tracksReading } from "./publications.ts";

const draft = {
  category: "investment_letter",
  title: "  Lettre d'investissement T4  ",
  summary: "Nos convictions pour le trimestre.",
  target: "all",
};

test("a draft: category, title, summary and target; the e-mail is on unless unticked", () => {
  const parsed = parseDraft(draft);
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.value, {
    category: "investment_letter",
    title: "Lettre d'investissement T4",
    summary: "Nos convictions pour le trimestre.",
    html: null,
    target: "all",
    organisationId: null,
    fundIds: [],
    sendEmail: true,
    documents: [],
  });
  const quiet = parseDraft({ ...draft, sendEmail: false });
  assert.ok(quiet.ok && quiet.value.sendEmail === false);
});

test("the start of a text for the e-mail: whole words, cut with « … »", () => {
  assert.equal(excerpt("Court."), "Court.");
  assert.equal(excerpt("un deux trois quatre", 12), "un deux …");
  assert.equal(excerpt("x".repeat(20), 10), `${"x".repeat(10)} …`); // one long word: cut where it is
  assert.ok(excerpt("mot ".repeat(400)).length <= 602);
});

test("a draft is refused with the first field that is wrong", () => {
  const error = (body: unknown) => {
    const parsed = parseDraft(body);
    return parsed.ok ? null : parsed.error;
  };
  assert.equal(error({ ...draft, category: "advert" }), "invalid_category");
  assert.equal(error({ ...draft, title: "   " }), "invalid_title");
  assert.equal(error({ ...draft, title: "x".repeat(LIMITS.title + 1) }), "invalid_title");
  assert.equal(error({ ...draft, summary: "" }), "invalid_summary");
  assert.equal(error({ ...draft, summary: "x".repeat(LIMITS.summary + 1) }), "invalid_summary");
  assert.equal(error({ ...draft, summary: "x".repeat(LIMITS.summary) }), null); // the text of a post: 10 000 characters
  assert.equal(error({ ...draft, html: 12 }), "invalid_html");
  assert.equal(error({ ...draft, html: "x".repeat(LIMITS.html + 1) }), "invalid_html");
  assert.equal(error({ ...draft, target: "world" }), "invalid_target");
  assert.equal(error({ ...draft, sendEmail: "yes" }), "invalid_send_email");
  assert.equal(error({ ...draft, documents: ["31; DROP"] }), "invalid_documents");
  assert.equal(error({ ...draft, documents: Array.from({ length: LIMITS.documents + 1 }, (_, i) => i + 1) }), "invalid_documents");
  assert.equal(error(null), "invalid_category");
});

test("the target: an organisation needs its id, funds need at least one", () => {
  assert.deepEqual(parseTarget({ target: "organisation", organisationId: 3 }), { ok: true, value: { target: "organisation", organisationId: 3, fundIds: [] } });
  assert.deepEqual(parseTarget({ target: "organisation" }), { ok: false, error: "invalid_target" });
  assert.deepEqual(parseTarget({ target: "funds", fundIds: [5, 6, 5] }), { ok: true, value: { target: "funds", organisationId: null, fundIds: [5, 6] } });
  assert.deepEqual(parseTarget({ target: "funds", fundIds: "5,6" }), { ok: true, value: { target: "funds", organisationId: null, fundIds: [5, 6] } });
  assert.deepEqual(parseTarget({ target: "funds", fundIds: [] }), { ok: false, error: "invalid_target" });
  assert.deepEqual(parseTarget({ target: "funds", fundIds: "" }), { ok: false, error: "invalid_target" });
  assert.deepEqual(parseTarget({ target: "funds", fundIds: "5,x" }), { ok: false, error: "invalid_target" });
  // Everyone: whatever else is sent is ignored
  assert.deepEqual(parseTarget({ target: "all", organisationId: 3, fundIds: [5] }), { ok: true, value: { target: "all", organisationId: null, fundIds: [] } });
});

test("the HTML content is kept as written, empty means none", () => {
  assert.equal(cleanHtml("  <p>Bonjour</p>\u0000 "), "<p>Bonjour</p>");
  assert.equal(cleanHtml(""), null);
  assert.equal(cleanHtml(undefined), null);
  assert.equal(cleanHtml(["<p>"]), undefined);
});

const publisher = { id: 7, isAdmin: false, isAuditor: false, canPublish: true };

test("who may do what: the author on their draft, then the author (or an administrator, to withdraw)", () => {
  assert.deepEqual(allowedActions({ status: "draft", authorId: 7 }, publisher), { edit: true, delete: true, publish: true, withdraw: false, correct: false });
  // Someone else's draft, even for an administrator: theirs to finish
  assert.deepEqual(allowedActions({ status: "draft", authorId: 8 }, { ...publisher, isAdmin: true }), {
    edit: false,
    delete: false,
    publish: false,
    withdraw: false,
    correct: false,
  });
  // The permission taken back: the draft stays, nothing more can be done with it
  assert.equal(allowedActions({ status: "draft", authorId: 7 }, { ...publisher, canPublish: false }).publish, false);
  assert.deepEqual(allowedActions({ status: "published", authorId: 7 }, publisher), { edit: false, delete: false, publish: false, withdraw: true, correct: true });
  // Someone else's publication: neither a colleague nor an administrator corrects it
  assert.deepEqual(allowedActions({ status: "published", authorId: 8 }, publisher), { edit: false, delete: false, publish: false, withdraw: false, correct: false });
  assert.deepEqual(allowedActions({ status: "published", authorId: 8 }, { ...publisher, isAdmin: true }), {
    edit: false,
    delete: false,
    publish: false,
    withdraw: true,
    correct: false,
  });
  assert.equal(allowedActions({ status: "published", authorId: 8 }, { ...publisher, canPublish: false, isAdmin: true }).withdraw, true);
  assert.equal(allowedActions({ status: "published", authorId: 7 }, { ...publisher, canPublish: false }).correct, false);
  assert.deepEqual(allowedActions({ status: "withdrawn", authorId: 7 }, publisher), { edit: false, delete: false, publish: false, withdraw: false, correct: false });
});

test("an auditor does nothing, whatever their permissions", () => {
  const auditor = { ...publisher, isAuditor: true, isAdmin: true };
  assert.deepEqual(allowedActions({ status: "draft", authorId: 7 }, auditor), { edit: false, delete: false, publish: false, withdraw: false, correct: false });
  assert.deepEqual(allowedActions({ status: "published", authorId: 7 }, auditor), { edit: false, delete: false, publish: false, withdraw: false, correct: false });
});

test("readings are tracked for readers, not for the author, administrators or auditors", () => {
  const reader = { id: 9, isAdmin: false, isAuditor: false };
  assert.equal(tracksReading(reader, 7), true);
  assert.equal(tracksReading(reader, 9), false);
  assert.equal(tracksReading({ ...reader, isAdmin: true }, 7), false);
  assert.equal(tracksReading({ ...reader, isAuditor: true }, 7), false);
});

test("the e-mail of a recipient: sent, opted out, or skipped", () => {
  const base = { published: true, reachable: true, optedOut: false, canSend: true };
  assert.equal(emailDecision(base), "send");
  assert.equal(emailDecision({ ...base, optedOut: true }), "opted_out");
  assert.equal(emailDecision({ ...base, published: false }), "skipped"); // withdrawn meanwhile
  assert.equal(emailDecision({ ...base, reachable: false, optedOut: true }), "skipped"); // deactivated
  assert.equal(emailDecision({ ...base, canSend: false }), "skipped"); // not kept to send later
});
