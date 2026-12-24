import { test } from "node:test";
import assert from "node:assert/strict";
import { audienceText, CATEGORY_LABEL, readingText, STATUS } from "./types.ts";

test("who a publication is for, in a few words", () => {
  assert.equal(audienceText({ target: "all", organisation: null, funds: [] }), "Tous");
  assert.equal(audienceText({ target: "organisation", organisation: { id: 3, name: "Cabinet Martin" }, funds: [] }), "Cabinet Martin");
  const funds = [
    { id: 5, name: "Fonds A" },
    { id: 6, name: "Fonds B" },
  ];
  assert.equal(audienceText({ target: "funds", organisation: null, funds }), "Fonds A, Fonds B"); // in no range
  // By range: access is given by range
  const signature = [
    { id: 2, name: "Horizon Allocation Balanced", range: "Horizon" },
    { id: 3, name: "Horizon Allocation Dynamic", range: "Horizon" },
  ];
  assert.equal(audienceText({ target: "funds", organisation: null, funds: signature }), "Gamme Horizon");
  assert.equal(audienceText({ target: "funds", organisation: null, funds: [...signature, { id: 9, name: "Patrimoine", range: "Héritage" }] }), "Gammes Horizon, Héritage");
  // The reader sees none of its funds' names: no name is made up
  assert.equal(audienceText({ target: "funds", organisation: null, funds: [] }), "Certaines gammes");
});

test("the reading figures, with the share of recipients", () => {
  assert.equal(readingText(12, 40), "12 lectures sur 40 (30 %)");
  assert.equal(readingText(1, 3), "1 lecture sur 3 (33 %)");
  assert.equal(readingText(0, 0), "Aucun destinataire");
});

test("every type and status reads in French", () => {
  assert.equal(CATEGORY_LABEL.regulatory, "Information réglementaire");
  assert.equal(Object.keys(CATEGORY_LABEL).length, 7);
  assert.deepEqual(STATUS.withdrawn, { label: "Retirée", tone: "error" });
});
