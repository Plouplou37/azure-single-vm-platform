// Emergency command, for when no administrator can sign in any more (the screens need one).
//
// invite-admin <email> [name]
//   Creates an administrator account, or resets an existing one (password, authenticator,
//   recovery codes, sessions), and prints a single-use activation link valid 72 hours.
//   An existing account made administrator leaves its organisation and its funds: an
//   administrator belongs to none (docs/roles-and-rights.md).
//   On the VM, through Run Command (only Azure administrators see the output):
//     cd /opt/platform && docker compose exec -T api node dist/cli.js invite-admin anne@example.com "Anne Martin"
//   On a PC: npm run cli -- invite-admin anne@example.com
import { restartActivation } from "./accounts.ts";
import { audit } from "./audit.ts";
import { createDb } from "./db.ts";
import { endAllAccess } from "./routes/access-periods.ts";

const [command, rawEmail, name] = process.argv.slice(2);
const email = rawEmail?.trim().toLowerCase();

if (command !== "invite-admin" || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('Usage: cli invite-admin <email> ["First Last"]');
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is missing");
  process.exit(1);
}

const db = createDb(process.env.DATABASE_URL);
const publicUrl = (process.env.PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, "");

try {
  await db.run(
    `INSERT INTO users (email, name, is_admin) VALUES (?, ?, TRUE)
     ON DUPLICATE KEY UPDATE is_admin = TRUE, is_auditor = FALSE, organisation_id = NULL, active = TRUE`,
    [email, name ?? email.split("@")[0]],
  );
  const [user] = await db.rows<{ id: number }>("SELECT id FROM users WHERE email = ?", [email]);
  if (!user) throw new Error("account not found after creation");
  await endAllAccess(db, Number(user.id), null);
  const link = await restartActivation(db, publicUrl, Number(user.id));
  await audit(db, { action: "user.admin_invited_from_server", actor: null, object: { type: "user", id: Number(user.id) }, detail: { email } });
  console.log(`Administrator ${email}: activation link, valid 72 hours, single use:\n${link}`);
} finally {
  await db.end();
}
