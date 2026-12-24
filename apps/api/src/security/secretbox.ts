// Encrypts the authenticator secrets before they go into MySQL (AES-256-GCM), and fingerprints
// the recovery codes (HMAC-SHA256). The key (MFA_ENCRYPTION_KEY) lives only in the VM's .env: a copy
// of the database, or of a backup, is not enough to generate anyone's codes, nor to find their
// recovery codes by trying every possible one.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

export type SecretBox = {
  seal(plain: Buffer): Buffer;
  open(sealed: Buffer): Buffer; // throws if the data was altered or the key is wrong
  fingerprint(value: string): string; // 64 hex characters, the same for the same value and key
};

export function createSecretBox(keyHex: string): SecretBox {
  const key = Buffer.from(keyHex, "hex");
  if (key.length !== 32) throw new Error("MFA_ENCRYPTION_KEY must be 64 hexadecimal characters (32 bytes)");
  // A key of its own for the fingerprints, derived from the same one: never the encryption key itself
  const fingerprintKey = Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "overlook recovery codes", 32));

  return {
    fingerprint(value) {
      return createHmac("sha256", fingerprintKey).update(value).digest("hex");
    },
    // Stored as: nonce (12 bytes) | authentication tag (16 bytes) | encrypted data
    seal(plain) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, nonce);
      const data = Buffer.concat([cipher.update(plain), cipher.final()]);
      return Buffer.concat([nonce, cipher.getAuthTag(), data]);
    },
    open(sealed) {
      // A full 16-byte tag, nothing shorter: Node would otherwise accept a truncated one
      if (sealed.length < 28) throw new Error("sealed value too short");
      const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12), { authTagLength: 16 });
      decipher.setAuthTag(sealed.subarray(12, 28));
      return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
    },
  };
}
