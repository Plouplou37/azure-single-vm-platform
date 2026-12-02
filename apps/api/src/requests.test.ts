import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allowedActions,
  cleanLines,
  cleanText,
  completeProblem,
  isValidIsin,
  readAmendment,
  readContent,
  readFundIds,
  referenceOf,
  statusAfterMessage,
  type RequestState,
} from "./requests.ts";

test("text: control characters dropped, line breaks and emoji kept, length checked", () => {
  assert.equal(cleanText("  Bonjour 😀\r\nà vous\u0007  ", 100), "Bonjour 😀\nà vous");
  assert.equal(cleanText("€ « é »", 100), "€ « é »");
  assert.equal(cleanText(" \u0007 ", 100), null);
  assert.equal(cleanText("abc", 2), null);
  assert.equal(cleanText(42, 100), null);
});

test("ISIN: format and check digit", () => {
  assert.ok(isValidIsin("US0378331005"));
  assert.ok(isValidIsin("fr0000120271"));
  assert.ok(!isValidIsin("US0378331006")); // wrong check digit
  assert.ok(!isValidIsin("US037833100"));
  assert.ok(!isValidIsin("1S0378331005"));
});

test("lines: free text, empty rows dropped, a side optional", () => {
  const { lines, problem } = cleanLines([
    { instrument: "  AAPL US\n Equity ", side: "sell", amount: "2 %" },
    { instrument: "", amount: "" },
    { instrument: "Renforcer la tech", side: "", amount: "" },
    { instrument: "FR0000120271", side: "hold", amount: "la moitié" },
  ]);
  assert.equal(problem, null);
  assert.deepEqual(lines, [
    { instrument: "AAPL US Equity", side: "sell", amount: "2 %" },
    { instrument: "Renforcer la tech", side: "", amount: "" },
    { instrument: "FR0000120271", side: "", amount: "la moitié" },
  ]);
  assert.deepEqual(cleanLines([{ side: "buy" }]), { lines: [], problem: null }); // a side alone says nothing
  assert.equal(cleanLines([{ side: "buy", amount: "5 %" }]).problem, "line_instrument_required");
  assert.equal(cleanLines(Array.from({ length: 31 }, () => ({ instrument: "X" }))).problem, "too_many_lines");
  assert.equal(cleanLines("x").problem, "invalid_lines");
});

const advice = {
  fundIds: [3, 4],
  subject: "Renforcer la tech",
  message: "Proposition",
  urgency: "high",
  desiredOn: "2026-11-20",
  form: { lines: [{ instrument: "Nasdaq 100", side: "buy", amount: "+2 %" }] },
};

test("a draft may be incomplete; what is there must be well-formed", () => {
  const draft = readContent({ fundIds: [3] });
  assert.equal(draft.ok, true);
  if (draft.ok) assert.equal(completeProblem(draft.value), "invalid_subject");
  assert.deepEqual(readContent({ fundIds: ["3"] }), { ok: false, error: "invalid_fund" });
  assert.deepEqual(readContent({ fundIds: [] }), { ok: false, error: "invalid_fund" });
  assert.deepEqual(readContent({ ...advice, desiredOn: "2026-02-30" }), { ok: false, error: "invalid_desired_date" });
  assert.deepEqual(readContent({ ...advice, urgency: "critical" }), { ok: false, error: "invalid_urgency" });
  assert.deepEqual(readContent({ ...advice, form: { lines: [{ amount: "3 %" }] } }), { ok: false, error: "line_instrument_required" });
});

test("funds: one or more, each once, in the order given; fundId alone still read", () => {
  assert.deepEqual(readFundIds({ fundIds: [4, 3, 4] }), [4, 3]);
  assert.deepEqual(readFundIds({ fundId: 5 }), [5]);
  assert.equal(readFundIds({ fundIds: Array.from({ length: 51 }, (_, i) => i + 1) }), null);
  assert.equal(readFundIds({ fundIds: [0] }), null);
});

test("sending: a subject; the message and the lines are optional", () => {
  const ok = readContent(advice);
  assert.equal(ok.ok, true);
  if (!ok.ok) return;
  assert.equal(completeProblem(ok.value), null);
  assert.deepEqual([ok.value.fundIds, ok.value.urgency, ok.value.desiredOn], [[3, 4], "high", "2026-11-20"]);
  const missing = (change: Record<string, unknown>) => {
    const r = readContent({ ...advice, ...change });
    return r.ok ? completeProblem(r.value) : r.error;
  };
  assert.equal(missing({ form: { lines: [] } }), null);
  assert.equal(missing({ form: undefined }), null);
  assert.equal(missing({ message: "" }), null);
  assert.equal(missing({ message: undefined }), null);
  assert.equal(missing({ subject: " " }), "invalid_subject");
  // A question is a conseil like the others: a subject and a message, no line; a type sent is ignored
  const question = readContent({ fundIds: [3], type: "question", subject: "Frais", message: "Quels frais ?" });
  assert.ok(question.ok && completeProblem(question.value) === null);
  if (question.ok) assert.deepEqual(question.value.form, { lines: [] });
});

const state = (s: Partial<RequestState> = {}): RequestState => ({ status: "new", authorId: 9, assignedTo: null, ...s });
const NONE = { edit: false, amend: false, reply: false, note: false, take: false, setStatus: [], close: [], validateClose: false, contestClose: false, reopen: false };

test("actions: advisers reply; managers take and close; no internal note, no status by hand", () => {
  assert.deepEqual(allowedActions(state(), "adviser", 1), { ...NONE, amend: true, reply: true });
  assert.deepEqual(allowedActions(state(), "manager", 1), {
    ...NONE,
    amend: true,
    reply: true,
    take: true,
    close: ["followed", "partly_followed", "not_followed", "abandoned"],
  });
  assert.deepEqual(allowedActions(state(), null, 1, true), NONE);
  assert.equal(allowedActions(state({ status: "in_progress", assignedTo: 1 }), "manager", 1).take, false);
});

test("a closure waits for the adviser side: an adviser validates or contests it, nobody does anything else", () => {
  const closing = state({ status: "closing", assignedTo: 4 });
  assert.deepEqual(allowedActions(closing, "adviser", 9), { ...NONE, validateClose: true, contestClose: true });
  assert.deepEqual(allowedActions(closing, "manager", 4), NONE);
  assert.deepEqual(allowedActions(closing, null, 1, true), NONE); // an administrator reopens only what is closed
  assert.equal(allowedActions(state({ status: "closed" }), "adviser", 9).validateClose, false);
});

test("a draft is its author's only; a closed request, only an administrator reopens it", () => {
  assert.equal(allowedActions(state({ status: "draft" }), "adviser", 9).edit, true);
  assert.equal(allowedActions(state({ status: "draft" }), "adviser", 1).edit, false); // a colleague
  assert.equal(allowedActions(state({ status: "draft" }), "manager", 9).edit, false);
  assert.deepEqual(allowedActions(state({ status: "draft" }), "adviser", 9).reply, false);
  assert.equal(allowedActions(state({ status: "closed" }), "manager", 1).reopen, false);
  assert.equal(allowedActions(state({ status: "closed" }), null, 1, true).reopen, true);
  assert.deepEqual(allowedActions(state({ status: "closed" }), "manager", 1).close, []);
});

test("status after a message or a change: the manager side answering waits for the adviser, the adviser answering gives the hand back", () => {
  assert.deepEqual(statusAfterMessage({ status: "new", assignedTo: null }, "manager"), { status: "waiting_adviser", takenBy: "author" });
  assert.deepEqual(statusAfterMessage({ status: "new", assignedTo: 4 }, "manager"), { status: "waiting_adviser", takenBy: null });
  assert.deepEqual(statusAfterMessage({ status: "in_progress", assignedTo: 4 }, "manager"), { status: "waiting_adviser", takenBy: null });
  assert.deepEqual(statusAfterMessage({ status: "waiting_adviser", assignedTo: 4 }, "manager"), { status: "waiting_adviser", takenBy: null });
  assert.deepEqual(statusAfterMessage({ status: "waiting_adviser", assignedTo: 4 }, "adviser"), { status: "in_progress", takenBy: null });
  assert.deepEqual(statusAfterMessage({ status: "new", assignedTo: null }, "adviser"), { status: "new", takenBy: null });
});

test("changing a sent conseil: either side, its lines and a reason", () => {
  assert.equal(allowedActions(state({ status: "closed" }), "adviser", 1).amend, false);
  assert.equal(allowedActions(state(), null, 1, true).amend, false); // an administrator who is not a member
  const ok = readAmendment({ form: advice.form, reason: "Exposition actions déjà élevée" });
  assert.ok(ok.ok && ok.value.form.lines.length === 1);
  assert.deepEqual(readAmendment({ form: advice.form, reason: " " }), { ok: false, error: "invalid_reason" });
  assert.deepEqual(readAmendment({ form: { lines: [{ amount: "3 %" }] }, reason: "x" }), { ok: false, error: "line_instrument_required" });
});

test("references: CON-year-five digits", () => {
  assert.equal(referenceOf(2026, 42), "CON-2026-00042");
});
