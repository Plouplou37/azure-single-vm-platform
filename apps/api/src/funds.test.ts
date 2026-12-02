import { test } from "node:test";
import assert from "node:assert/strict";
import { parseContact, parseFundLink, parseLeads, parseShareClass } from "./funds.ts";

const error = (parsed: { ok: boolean; error?: string }) => (parsed.ok ? null : parsed.error);

test("an organisation linked to a fund: managing it, or advising it", () => {
  assert.deepEqual(parseFundLink({ organisationId: 3, side: "manager" }), { ok: true, value: { organisationId: 3, side: "manager" } });
  assert.deepEqual(parseFundLink({ organisationId: 4, side: "adviser" }), { ok: true, value: { organisationId: 4, side: "adviser" } });
  assert.equal(error(parseFundLink({ organisationId: "3", side: "manager" })), "invalid_organisation");
  assert.equal(error(parseFundLink({ organisationId: 3, side: "owner" })), "invalid_side");
  assert.equal(error(parseFundLink(null)), "invalid_organisation");
});

test("a fund's lead managers: none, one or two accounts, each once", () => {
  assert.deepEqual(parseLeads({ userIds: [] }), { ok: true, value: [] });
  assert.deepEqual(parseLeads({ userIds: [9, 12] }), { ok: true, value: [9, 12] });
  assert.deepEqual(parseLeads({ userIds: [9, 9] }), { ok: true, value: [9] });
  assert.equal(error(parseLeads({ userIds: [9, 12, 15] })), "too_many_leads");
  assert.equal(error(parseLeads({ userIds: ["9"] })), "invalid_lead_manager");
  assert.equal(error(parseLeads({ userIds: 9 })), "invalid_lead_manager");
  assert.equal(error(parseLeads(undefined)), "invalid_lead_manager");
});

test("a share class: name, valid ISIN, optional Bloomberg ticker, currency, open unless said otherwise", () => {
  assert.deepEqual(parseShareClass({ name: " A ", isin: "fr0010148007", bloombergTicker: " SANMAXA   FP Equity ", currency: "eur" }), {
    ok: true,
    value: { name: "A", isin: "FR0010148007", bloombergTicker: "SANMAXA FP Equity", currency: "EUR", active: true },
  });
  assert.deepEqual(parseShareClass({ name: "I", isin: "FR 0013 3707 15", bloombergTicker: "", currency: "USD", active: false }), {
    ok: true,
    value: { name: "I", isin: "FR0013370715", bloombergTicker: null, currency: "USD", active: false },
  });
});

test("a share class is refused with the first field that is wrong", () => {
  const ok = { name: "A", isin: "FR0010148007", currency: "EUR" };
  assert.equal(error(parseShareClass({ ...ok, name: "" })), "invalid_share_class_name");
  assert.equal(error(parseShareClass({ ...ok, name: "x".repeat(51) })), "invalid_share_class_name");
  assert.equal(error(parseShareClass({ ...ok, name: "A\nB" })), "invalid_share_class_name");
  assert.equal(error(parseShareClass({ ...ok, isin: "FR0010148008" })), "invalid_isin"); // wrong check digit
  assert.equal(error(parseShareClass({ ...ok, isin: 12 })), "invalid_isin");
  assert.equal(error(parseShareClass({ ...ok, bloombergTicker: "SANMAXA <FP>" })), "invalid_bloomberg_ticker");
  assert.equal(error(parseShareClass({ ...ok, bloombergTicker: "x".repeat(41) })), "invalid_bloomberg_ticker");
  assert.equal(error(parseShareClass({ ...ok, currency: "EURO" })), "invalid_currency");
  assert.equal(error(parseShareClass({ ...ok, currency: undefined })), "invalid_currency");
  assert.equal(error(parseShareClass({ ...ok, active: "yes" })), "invalid_request");
  assert.equal(error(parseShareClass(null)), "invalid_share_class_name");
});

test("a contact: a name, then an optional role, e-mail address and phone number", () => {
  assert.deepEqual(parseContact({ name: "  Marie Dupont ", role: "Dépositaire", email: "Marie.Dupont@Banque.fr", phone: "+33 (0)1 23 45 67 89" }), {
    ok: true,
    value: { name: "Marie Dupont", role: "Dépositaire", email: "marie.dupont@banque.fr", phone: "+33 (0)1 23 45 67 89" },
  });
  assert.deepEqual(parseContact({ name: "Cabinet Martin", role: "", email: " ", phone: null }), {
    ok: true,
    value: { name: "Cabinet Martin", role: null, email: null, phone: null },
  });
});

test("a contact is refused with the first field that is wrong", () => {
  assert.equal(error(parseContact({ name: "" })), "invalid_contact_name");
  assert.equal(error(parseContact({ name: "Deux\nlignes" })), "invalid_contact_name");
  assert.equal(error(parseContact({ name: "A", role: "x".repeat(101) })), "invalid_contact_role");
  assert.equal(error(parseContact({ name: "A", email: "pas-une-adresse" })), "invalid_email");
  assert.equal(error(parseContact({ name: "A", phone: "01 23 <script>" })), "invalid_phone");
  assert.equal(error(parseContact(null)), "invalid_contact_name");
});
