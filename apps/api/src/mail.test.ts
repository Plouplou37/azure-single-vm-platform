import { test } from "node:test";
import assert from "node:assert/strict";
import { activationMail, notificationMail, resetMail, withSignature, type Mail, type Mailer } from "./mail.ts";

// A mailer that keeps what it is given
function recorder(): { mailer: Mailer; sent: Mail[] } {
  const sent: Mail[] = [];
  return { mailer: async (mail) => void sent.push(mail), sent };
}

test("the company's name signs the end of the e-mail", async () => {
  const { mailer, sent } = recorder();
  await withSignature(mailer, "Exemple Gestion")(activationMail("a@exemple.fr", "https://site/activation?token=t"));
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.to, "a@exemple.fr");
  assert.equal(sent[0]?.subject, "Overlook : activez votre compte");
  assert.ok(sent[0]?.text.endsWith("en scannant un QR code.\n\nExemple Gestion"));
});

test("no name set: the mailer is given back as it is, the e-mails go unsigned", async () => {
  const { mailer, sent } = recorder();
  assert.equal(withSignature(mailer, ""), mailer);
  assert.equal(withSignature(mailer, "   "), mailer);
  const mail = resetMail("a@exemple.fr", "https://site/reinitialisation?token=t");
  await withSignature(mailer, "")(mail);
  assert.deepEqual(sent, [mail]);
});

test("the name is trimmed and the mail given is not changed", async () => {
  const { mailer, sent } = recorder();
  const mail = notificationMail("a@exemple.fr", "https://site/demandes/1");
  const before = mail.text;
  await withSignature(mailer, "  Exemple Gestion \n")(mail);
  assert.equal(mail.text, before);
  assert.equal(sent[0]?.text, `${before}\n\nExemple Gestion`);
});

test("the templates end on their last sentence: no signature, no blank line left", () => {
  for (const mail of [activationMail("a@x.fr", "L"), resetMail("a@x.fr", "L"), notificationMail("a@x.fr", "L")]) {
    assert.match(mail.text, /\.$/);
  }
});
