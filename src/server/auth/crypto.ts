import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveDataDir } from "@/server/db/client";

const HKDF_SALT = Buffer.from("rencanaku-hkdf-salt-v1", "utf8");
const AES_KEY_INFO = Buffer.from("rencanaku:aes-gcm:v1", "utf8");
const SESSION_KEY_INFO = Buffer.from("rencanaku:iron-session:v1", "utf8");
const KEY_LENGTH_BYTES = 32;
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const SECRET_FILENAME = ".secret";
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export interface CryptoOptions {
  secret?: string;
  dataDir?: string;
}

function getSecretFilePath(dataDirOverride?: string): string {
  return path.join(resolveDataDir(dataDirOverride), SECRET_FILENAME);
}

function ensureSecretFile(secretPath: string): string {
  const dir = path.dirname(secretPath);
  fs.mkdirSync(dir, { recursive: true });

  if (fs.existsSync(secretPath)) {
    const existing = fs.readFileSync(secretPath, "utf8").trim();
    if (existing.length > 0) {
      return existing;
    }
  }

  const generated = crypto.randomBytes(32).toString("base64url");
  const tempPath = `${secretPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.writeFileSync(tempPath, `${generated}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tempPath, secretPath);
    try {
      fs.chmodSync(secretPath, 0o600);
    } catch {
      // Abaikan pada filesystem tanpa mode POSIX.
    }
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // Abaikan error pembersihan sementara.
    }
    throw error;
  }

  return generated;
}

export function resolveMasterSecret(options?: CryptoOptions): string {
  if (options?.secret && options.secret.trim().length > 0) {
    return options.secret.trim();
  }

  const envSecret = process.env.APP_SECRET?.trim();
  if (envSecret && envSecret.length > 0) {
    return envSecret;
  }

  const secretPath = getSecretFilePath(options?.dataDir);
  return ensureSecretFile(secretPath);
}

function deriveKey(info: Buffer, options?: CryptoOptions): Buffer {
  const masterSecret = resolveMasterSecret(options);
  const derived = crypto.hkdfSync(
    "sha256",
    Buffer.from(masterSecret, "utf8"),
    HKDF_SALT,
    info,
    KEY_LENGTH_BYTES
  );
  return Buffer.from(derived);
}

export function deriveEncryptionKey(options?: CryptoOptions): Buffer {
  return deriveKey(AES_KEY_INFO, options);
}

export function deriveSessionPassword(options?: CryptoOptions): string {
  return deriveKey(SESSION_KEY_INFO, options).toString("base64url");
}

function decodeBase64Segment(segment: string, label: string): Buffer {
  if (!segment || segment.length % 4 !== 0 || !BASE64_PATTERN.test(segment)) {
    throw new Error(`Format segmen ${label} tidak valid.`);
  }
  return Buffer.from(segment, "base64");
}

/**
 * Enkripsi teks rahasia dengan AES-256-GCM dan kunci turunan HKDF.
 * Format keluaran: `iv.tag.ciphertext` (masing-masing base64 standar).
 */
export function encryptSecret(
  plaintext: string,
  options?: CryptoOptions
): string {
  const key = deriveEncryptionKey(options);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(".");
}

/**
 * Dekripsi teks rahasia berformat `iv.tag.ciphertext` (base64).
 * Melempar error generik bila format tidak valid, data diubah, atau kunci berbeda.
 */
export function decryptSecret(
  payload: string,
  options?: CryptoOptions
): string {
  if (typeof payload !== "string") {
    throw new Error("Data terenkripsi tidak valid.");
  }

  const parts = payload.split(".");
  if (parts.length !== 3) {
    throw new Error("Format data terenkripsi harus iv.tag.ciphertext.");
  }

  const [ivB64, tagB64, ciphertextB64] = parts;
  const iv = decodeBase64Segment(ivB64, "iv");
  const tag = decodeBase64Segment(tagB64, "tag");

  if (iv.length !== IV_LENGTH_BYTES) {
    throw new Error("Panjang IV tidak valid.");
  }
  if (tag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Panjang tag autentikasi tidak valid.");
  }

  // Ciphertext kosong sah untuk plaintext string kosong.
  const ciphertext =
    ciphertextB64 === ""
      ? Buffer.alloc(0)
      : decodeBase64Segment(ciphertextB64, "ciphertext");

  const key = deriveEncryptionKey(options);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  try {
    const plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return plaintext.toString("utf8");
  } catch {
    throw new Error("Gagal mendekripsi data rahasia.");
  }
}
