import {
  hash as argon2Hash,
  verify as argon2Verify,
  type Algorithm,
  type Options,
  type Version,
} from "@node-rs/argon2";

export const PASSWORD_MIN_LENGTH = 10;

// Nilai numerik sesuai index.d.ts @node-rs/argon2 2.2.2 karena const enum terhapus saat runtime.
const ARGON2ID_ALGORITHM = 2 as Algorithm;
const ARGON2_VERSION_19 = 1 as Version;

export const ARGON2_OPTIONS: Readonly<Options> = {
  algorithm: ARGON2ID_ALGORITHM,
  version: ARGON2_VERSION_19,
  memoryCost: 19456, // 19 MiB (dalam KiB)
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("Password tidak boleh kosong.");
  }
  return argon2Hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(
  storedHash: string,
  candidatePassword: string
): Promise<boolean> {
  if (
    typeof storedHash !== "string" ||
    !storedHash.startsWith("$argon2id$") ||
    typeof candidatePassword !== "string" ||
    candidatePassword.length === 0
  ) {
    return false;
  }

  try {
    return await argon2Verify(storedHash, candidatePassword, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}
