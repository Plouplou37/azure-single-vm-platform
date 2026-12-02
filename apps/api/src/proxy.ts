// Who may tell the API the visitor's address (X-Forwarded-For, read into req.ip for the rate limits
// and the audit trail): Caddy only. Caddy replaces any X-Forwarded-For a visitor sends with the real
// address. Other containers also reach api:4000 (web on `app`, clamav on `antivirus`): what they
// send is not believed, and they are taken at their own address.
// Caddy has no fixed address on the VM: its name is looked up now and then. Until the first answer,
// nobody is trusted (a visitor's requests then count under Caddy's address for a few seconds).
import { lookup } from "node:dns/promises";

export type TrustProxy = (address: string, hop: number) => boolean;

// "::ffff:10.0.1.5" (IPv4 on a dual-stack socket) is 10.0.1.5
const plain = (address: string) => address.replace(/^::ffff:/, "");

export function trustedProxy(host: string, everyMs = 30_000): TrustProxy {
  let addresses = new Set<string>();
  const refresh = async () => {
    try {
      addresses = new Set((await lookup(host, { all: true })).map((a) => plain(a.address)));
    } catch {
      // not resolvable for now (Caddy restarting): the last addresses stay
    }
  };
  void refresh();
  setInterval(refresh, everyMs).unref();
  return (address) => addresses.has(plain(address));
}
