import { test } from "node:test";
import assert from "node:assert/strict";
import { currentAccess, dayBefore, dayOf, parisToday, visibleFunds, visibleOfficialDocuments, visiblePublications, visibleRequests } from "./access.ts";
import { auditCsv, auditTable, type AuditRow } from "./audit.ts";
import { prepareMigration } from "./migrations.ts";

const user = { id: 7, email: "a@b.fr", name: "", isAdmin: false, isAuditor: false, organisationId: null, canPublish: false };

test("visible funds: administrators and auditors see every fund", () => {
  assert.deepEqual(visibleFunds({ ...user, isAdmin: true }, "r.fund_id"), { sql: "TRUE", params: [] });
  assert.deepEqual(visibleFunds({ ...user, isAuditor: true }, "r.fund_id"), { sql: "TRUE", params: [] });
});

test("visible funds: a user, only the active funds of the ranges they have a current access to", () => {
  const { sql, params } = visibleFunds(user, "r.fund_id");
  assert.match(sql, /^r\.fund_id IN \(SELECT f\.id FROM funds f JOIN range_access fa ON fa\.range_id = f\.range_id/);
  assert.match(sql, /fa\.user_id = \? AND f\.active AND \(fa\.starts_on <= '\d{4}-\d{2}-\d{2}'/);
  assert.deepEqual(params, [7]);
});

test("visible conseils: one of their funds visible; everything for administrators and auditors", () => {
  assert.deepEqual(visibleRequests({ ...user, isAdmin: true }), { sql: "TRUE", params: [] });
  const { sql, params } = visibleRequests(user);
  assert.match(sql, /^EXISTS \(SELECT 1 FROM request_funds rf WHERE rf\.request_id = r\.id AND rf\.fund_id IN \(SELECT f\.id FROM funds f JOIN range_access fa/);
  assert.deepEqual(params, [7]);
  assert.throws(() => visibleRequests(user, "r; DROP TABLE users"));
});

test("visible publications: administrators and auditors see them all", () => {
  assert.deepEqual(visiblePublications({ ...user, isAdmin: true }), { sql: "TRUE", params: [] });
  assert.deepEqual(visiblePublications({ ...user, isAuditor: true }), { sql: "TRUE", params: [] });
});

test("visible publications: a user, their own and the published ones whose target includes them", () => {
  const { sql, params } = visiblePublications({ ...user, organisationId: 3 });
  assert.match(sql, /^\(p\.author_id = \? OR \(p\.status = 'published' AND/);
  assert.match(sql, /p\.target = 'all' AND EXISTS \(SELECT 1 FROM range_access fa JOIN funds f/);
  assert.match(sql, /p\.target = 'organisation' AND p\.organisation_id = \?/);
  assert.match(sql, /p\.target = 'funds' AND EXISTS \(SELECT 1 FROM publication_funds pf\s+WHERE pf\.publication_id = p\.id AND pf\.fund_id IN \(SELECT f\.id FROM funds f JOIN range_access fa/);
  assert.deepEqual(params, [7, 7, 3, 7]); // author, a fund for "all", organisation, the funds' access
  assert.deepEqual(visiblePublications(user).params, [7, 7, 0, 7]); // no organisation: matches none
  assert.throws(() => visiblePublications(user, "p; DROP TABLE users"));
});

test("visible official documents: everything for administrators and auditors; for a user, those of their funds, archived ones on the manager side only", () => {
  assert.deepEqual(visibleOfficialDocuments({ ...user, isAdmin: true }), { sql: "TRUE", params: [] });
  assert.deepEqual(visibleOfficialDocuments({ ...user, isAuditor: true }), { sql: "TRUE", params: [] });
  const { sql, params } = visibleOfficialDocuments(user);
  assert.match(sql, /^\(od\.fund_id IN \(SELECT f\.id FROM funds f JOIN range_access fa/);
  assert.match(sql, /od\.archived_at IS NULL OR EXISTS \(SELECT 1 FROM range_access fm JOIN funds fmf ON fmf\.range_id = fm\.range_id\s+WHERE fmf\.id = od\.fund_id AND fm\.user_id = \? AND fm\.side = 'manager'/);
  assert.deepEqual(params, [7, 7]);
  assert.throws(() => visibleOfficialDocuments(user, "od; DROP TABLE users"));
});

test("access periods: in force from the first day to the last day included", () => {
  assert.equal(currentAccess("fa", "2026-11-10"), "(fa.starts_on <= '2026-11-10' AND (fa.ends_on IS NULL OR fa.ends_on >= '2026-11-10'))");
  assert.throws(() => currentAccess("fa; DROP TABLE users", "2026-11-10"));
  assert.throws(() => currentAccess("fa", "2026-11-10' OR '1"));
});

test("Paris days: the date changes at midnight in Paris, not in UTC", () => {
  assert.equal(parisToday(new Date("2026-11-10T22:30:00Z")), "2026-11-10"); // 23:30 in Paris (winter)
  assert.equal(parisToday(new Date("2026-11-10T23:30:00Z")), "2026-11-11"); // 00:30 in Paris
  assert.equal(parisToday(new Date("2026-07-10T22:30:00Z")), "2026-07-11"); // 00:30 in Paris (summer)
  assert.equal(dayBefore("2026-03-01"), "2026-02-28");
  assert.equal(dayBefore("2027-01-01"), "2026-12-31");
});

test("days typed in a form: only real dates", () => {
  assert.equal(dayOf("2026-12-31"), "2026-12-31");
  assert.equal(dayOf("2026-02-30"), null);
  assert.equal(dayOf("31/12/2026"), null);
  assert.equal(dayOf(20261231), null);
});

test("visible funds: the column name cannot carry SQL", () => {
  assert.throws(() => visibleFunds(user, "1) OR (1"));
});

test("audit table: separate database on the VM, main schema elsewhere", () => {
  assert.equal(auditTable(undefined), "audit_log");
  assert.equal(auditTable(""), "audit_log");
  assert.equal(auditTable("platform_audit"), "`platform_audit`.audit_log");
  assert.throws(() => auditTable("x`; DROP TABLE users; --"));
});

test("migrations: the audit table placeholder is replaced", () => {
  const sql = "CREATE TABLE {{audit_log}} (id INT); INSERT INTO {{audit_log}} VALUES (1);";
  assert.equal(
    prepareMigration(sql, "`platform_audit`.audit_log"),
    "CREATE TABLE `platform_audit`.audit_log (id INT); INSERT INTO `platform_audit`.audit_log VALUES (1);",
  );
});

test("audit CSV: Excel formulas are neutralised, separators quoted", () => {
  const row: AuditRow = {
    id: 1,
    createdAt: "2026-11-10T09:00:00.000Z",
    userId: 7,
    userEmail: "a@b.fr",
    userRole: "admin",
    action: "fund.created",
    outcome: "ok",
    objectType: "fund",
    objectId: 3,
    fundId: 3,
    detail: { name: "=HYPERLINK(\"x\")" },
    ip: "10.0.0.1",
  };
  const csv = auditCsv([{ ...row }, { ...row, id: 2, userEmail: "=cmd|' /C calc'!A0", detail: { name: "a;b" } }]);
  assert.ok(csv.startsWith("﻿"), "BOM: Excel reads the file as UTF-8");
  const [header, first, second] = csv.slice(1).trim().split("\r\n");
  assert.equal(header, "id;date_utc;user_id;user_email;action;object_type;object_id;fund_id;detail;ip;outcome;user_role");
  assert.equal(first, '1;2026-11-10T09:00:00.000Z;7;a@b.fr;fund.created;fund;3;3;"{""name"":""=HYPERLINK(\\""x\\"")""}";10.0.0.1;ok;admin');
  assert.match(second!, /;'=cmd\|' \/C calc'!A0;/);
  assert.match(second!, /;"{""name"":""a;b""}";/);
});
