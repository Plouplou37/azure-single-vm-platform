import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { keyRecoveryCodes } from "./accounts.ts";
import { createApp } from "./app.ts";
import { createDb } from "./db.ts";
import { clamavScanner, eicarOnlyScanner, type Scanner } from "./files/scanner.ts";
import { createBlobStorage, createStorage } from "./files/storage.ts";
import { graphConfig, graphMailer } from "./graph.ts";
import { createHub } from "./live.ts";
import { trustedProxy } from "./proxy.ts";
import { startTasks } from "./tasks.ts";
import { consoleMailer, withSignature, type Mailer } from "./mail.ts";
import { createSecretBox } from "./security/secretbox.ts";

const env = process.env;
const production = env.NODE_ENV === "production";
const port = Number(env.PORT ?? 4000);
const publicUrl = (env.PUBLIC_URL ?? "http://localhost:3000").replace(/\/$/, "");

// On the VM the database and the encryption key are mandatory; on a developer PC the API starts without them
if (production && (!env.DATABASE_URL || !env.MFA_ENCRYPTION_KEY)) {
  console.error("DATABASE_URL or MFA_ENCRYPTION_KEY is missing");
  process.exit(1);
}
if (!env.MFA_ENCRYPTION_KEY) {
  console.warn("MFA_ENCRYPTION_KEY missing: temporary key, authenticators set up now stop working at the next restart");
}

const db = env.DATABASE_URL ? createDb(env.DATABASE_URL) : null;
const box = createSecretBox(env.MFA_ENCRYPTION_KEY ?? randomBytes(32).toString("hex"));
// The recovery codes written before their HMAC get it now (accounts.ts). Never with the temporary
// key: the next start would no longer recognise them (the development database is shared).
if (db && env.MFA_ENCRYPTION_KEY) {
  keyRecoveryCodes(db, box)
    .then((n) => n > 0 && console.log(`${n} recovery codes converted to their HMAC`))
    .catch((err: unknown) => console.error("Recovery codes not converted, tried again at the next start:", err));
}
// E-mails: through Microsoft Graph once its four settings are set (on the VM: ansible/group_vars/all.yml
// and Key Vault; on a PC:
// .env, to try real sending). Otherwise written in the console on a PC, and not sent on the VM.
function chooseSender(): Mailer | null {
  const fallback = production ? null : consoleMailer;
  try {
    const graph = graphConfig(env);
    if (graph) {
      console.log(`E-mails sent through Microsoft Graph, from ${graph.from}`);
      return graphMailer(graph);
    }
    if (production) console.warn("Microsoft Graph not configured: no e-mail is sent");
  } catch (err) {
    console.error(`${err instanceof Error ? err.message : err}: e-mails are not sent through Graph`);
  }
  return fallback;
}
const sender = chooseSender();
// Every e-mail is signed with the name of the management company running this environment
const mailer = sender && withSignature(sender, env.COMPANY_NAME ?? "");

// Documents: on the VM, Azure Blob Storage when FILES_STORAGE_ACCOUNT is set (infra/files.tf),
// /data/files otherwise. On a PC, FILES_DIR (apps/api/.env_dev), or
// apps/api/.files when it is empty. Uploads being checked always wait in that folder's tmp/.
// Antivirus: the clamav container on the VM. Without it in production, every upload is refused:
// nothing goes unchecked.
const refuseEverything: Scanner = {
  name: "none",
  scan: async () => {
    throw new Error("CLAMAV_HOST is not set");
  },
};
const scanner = env.CLAMAV_HOST ? clamavScanner(env.CLAMAV_HOST, Number(env.CLAMAV_PORT ?? 3310)) : production ? refuseEverything : eicarOnlyScanner;
if (production && !env.CLAMAV_HOST) console.error("CLAMAV_HOST missing: every upload will be refused");
const filesDir = env.FILES_DIR || (production ? "/data/files" : ".files");
const storage = env.FILES_STORAGE_ACCOUNT
  ? await createBlobStorage({ account: env.FILES_STORAGE_ACCOUNT, container: "documents", tmpDir: join(filesDir, "tmp") })
  : await createStorage(filesDir);
console.log(env.FILES_STORAGE_ACCOUNT ? `Documents in Azure Blob Storage: ${env.FILES_STORAGE_ACCOUNT}` : `Documents in ${filesDir}`);

// Live connections and background tasks (notifications, reminders, purge), in this process
const hub = createHub();
const tasks = db ? startTasks({ db, hub, mailer, publicUrl, storage }) : null;

// The visitor's address comes from Caddy alone (TRUSTED_PROXY_HOST, docker-compose.yml); on a PC,
// from the Next.js dev server on the same machine
const trustProxy = env.TRUSTED_PROXY_HOST ? trustedProxy(env.TRUSTED_PROXY_HOST) : "loopback";

const server = createApp({ db, box, mailer, publicUrl, files: { storage, scanner }, hub, afterChange: () => tasks?.kick(), trustProxy }).listen(port, () => {
  console.log(`API listening on port ${port}` + (db ? "" : ", no database configured"));
});

// docker compose stop / deploy: finish the requests in progress, then close the database connections
process.on("SIGTERM", () => {
  tasks?.stop();
  server.close(async () => {
    await db?.end();
    process.exit(0);
  });
  // Live connections never end on their own: 5 seconds for the requests in progress, then cut
  // (the pages reconnect to the new version by themselves)
  setTimeout(() => server.closeAllConnections(), 5000).unref();
});
