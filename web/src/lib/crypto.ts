/**
 * Client-side cryptography — v0.2.0
 *
 * Key hierarchy:
 *   random mek_salt (made by the browser at registration)
 *   + User Password
 *   → Argon2id (libsodium crypto_pwhash) → root key, split into:
 *       KEK (Key Encryption Key): opens the MEK, never leaves the browser
 *       auth key: proves the login to the server
 *
 *   random MEK (generated at registration)
 *   → XChaCha20-Poly1305(MEK, KEK) → mek_envelope (stored on server in users table)
 *
 *   On login: unwrap mek_envelope with KEK → MEK
 *
 *   random CEK (per vault)
 *   → XChaCha20-Poly1305(CEK, MEK) → cek_envelope (stored on server in vaults table)
 *
 *   vault entry data
 *   → XChaCha20-Poly1305(plaintext, CEK) → encrypted_data
 *
 *   Recovery key (optional):
 *   24-word BIP39 mnemonic → 32-byte REK
 *   → XChaCha20-Poly1305(MEK, REK) → recovery_key_envelope (stored on server)
 *
 * The server never receives the password, MEK, KEK, REK, CEK, or any plaintext.
 * The auth key does not give the KEK, because both come from a one-way function.
 * Password changes only require re-wrapping the MEK (CEK envelopes are unchanged).
 */

import sodium from "libsodium-wrappers-sumo";
import { generateMnemonic, mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { localizeError } from "../i18n/errors.ts";

let ready = false;

async function ensureReady() {
  if (!ready) {
    await sodium.ready;
    ready = true;
  }
}

// ─── Argon2id parameters ─────────────────────────────────────────────────────

export interface Argon2Params {
  memory: number;      // kibibytes
  iterations: number;
  parallelism: number;
  key_length: number;
}

// Defaults matching the server's defaultArgon2ParamsJSON()
const DEFAULT_ARGON2_PARAMS: Argon2Params = {
  memory: 65536,
  iterations: 3,
  parallelism: 4,
  key_length: 32,
};

// ─── MEK Salt ────────────────────────────────────────────────────────────────

/**
 * Generate a random 16-byte salt for Argon2id KEK derivation.
 * Called client-side at registration and sent to the server.
 */
export async function generateMEKSalt(): Promise<string> {
  await ensureReady();
  return bytesToHex(sodium.randombytes_buf(16));
}

// ─── Key Derivation (Argon2id) ───────────────────────────────────────────────

export interface PasswordKeys {
  kek: Uint8Array; // opens the MEK, must stay in the browser
  authKey: string; // hex, the server gets this in place of the password
}

const KDF_CONTEXT = "dearones"; // libsodium needs exactly 8 characters

/**
 * Derive the KEK and the auth key from the password.
 * A change here locks out all existing accounts.
 */
export async function derivePasswordKeys(
  password: string,
  mekSaltHex: string,
  params: Argon2Params = DEFAULT_ARGON2_PARAMS
): Promise<PasswordKeys> {
  await ensureReady();
  const salt = hexToBytes(mekSaltHex);
  // Weak values from the server would make it easy to guess the password from the auth key.
  if (
    salt.length !== 16 ||
    params.memory < DEFAULT_ARGON2_PARAMS.memory ||
    params.iterations < DEFAULT_ARGON2_PARAMS.iterations
  ) {
    throw new Error(localizeError("unsafe_key_settings", "The server sent unsafe key settings. Nothing was sent."));
  }

  const root = sodium.crypto_pwhash(
    sodium.crypto_kdf_KEYBYTES,
    // Different keyboards can send the same accented letter as different bytes.
    new TextEncoder().encode(password.normalize("NFKC")),
    salt,
    params.iterations,
    params.memory * 1024, // libsodium expects bytes
    sodium.crypto_pwhash_ALG_ARGON2ID13
  );
  return {
    kek: sodium.crypto_kdf_derive_from_key(32, 1, KDF_CONTEXT, root),
    authKey: bytesToHex(sodium.crypto_kdf_derive_from_key(32, 2, KDF_CONTEXT, root)),
  };
}

// ─── MEK Management ─────────────────────────────────────────────────────────

/**
 * Generate a random 256-bit Master Encryption Key.
 * Called once at registration. The MEK never changes.
 */
export async function generateMEK(): Promise<Uint8Array> {
  await ensureReady();
  return sodium.randombytes_buf(32);
}

/**
 * Wrap (encrypt) the MEK with the KEK → mek_envelope.
 * Stored on the server; returned on every login.
 */
export async function wrapMEK(mek: Uint8Array, kek: Uint8Array): Promise<string> {
  return encryptRaw(mek, kek);
}

/**
 * Unwrap (decrypt) the mek_envelope with the KEK to recover the MEK.
 */
export async function unwrapMEK(envelope: string, kek: Uint8Array): Promise<Uint8Array> {
  return decryptRaw(envelope, kek);
}

// ─── Content Encryption Key (CEK) Management ────────────────────────────────

/**
 * Generate a random 256-bit Content Encryption Key for a new vault.
 */
export async function generateCEK(): Promise<Uint8Array> {
  await ensureReady();
  return sodium.randombytes_buf(32);
}

/**
 * Wrap a CEK with the MEK → cek_envelope (stored on vault row).
 */
export async function wrapCEK(cek: Uint8Array, mek: Uint8Array): Promise<string> {
  return encryptRaw(cek, mek);
}

/**
 * Unwrap a cek_envelope with the MEK to recover the CEK.
 */
export async function unwrapCEK(envelope: string, mek: Uint8Array): Promise<Uint8Array> {
  return decryptRaw(envelope, mek);
}

// ─── Data Encryption ─────────────────────────────────────────────────────────

/**
 * Encrypt a UTF-8 string with a CEK (XChaCha20-Poly1305).
 * Returns a base64url-encoded payload safe for storage.
 */
export async function encrypt(plaintext: string, cek: Uint8Array): Promise<string> {
  return encryptRaw(new TextEncoder().encode(plaintext), cek);
}

/**
 * Decrypt a base64url-encoded payload with a CEK.
 */
export async function decrypt(payload: string, cek: Uint8Array): Promise<string> {
  const plainbytes = await decryptRaw(payload, cek);
  return new TextDecoder().decode(plainbytes);
}

/**
 * Encrypt an object as JSON with a CEK.
 */
export async function encryptObject<T>(obj: T, cek: Uint8Array): Promise<string> {
  return encrypt(JSON.stringify(obj), cek);
}

/**
 * Decrypt and parse a JSON-encrypted object.
 */
export async function decryptObject<T>(payload: string, cek: Uint8Array): Promise<T> {
  const json = await decrypt(payload, cek);
  return JSON.parse(json) as T;
}

// ─── Beneficiary Key Wrapping ─────────────────────────────────────────────────

// These values are part of the v1 format. Do not change them for v1.
const ACCESS_KEY_V1 = { iterations: 3, memoryBytes: 64 * 1024 * 1024 };
const ACCESS_KEY_WORDS = 6; // 66 random bits

/** Make a random access key that is easy to write on paper. */
export async function generateAccessKey(): Promise<string> {
  await ensureReady();
  return Array.from(
    { length: ACCESS_KEY_WORDS },
    () => wordlist[sodium.randombytes_uniform(wordlist.length)]
  ).join(" ");
}

/** Capital letters, extra spaces and hyphens must not stop a recipient. */
export function normalizeAccessKey(accessKey: string): string {
  return accessKey
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{Pd}]+/gu, " ")
    .trim();
}

function deriveBeneficiaryKey(accessKey: string, salt: Uint8Array): Uint8Array {
  return sodium.crypto_pwhash(
    32,
    new TextEncoder().encode(normalizeAccessKey(accessKey)),
    salt,
    ACCESS_KEY_V1.iterations,
    ACCESS_KEY_V1.memoryBytes,
    sodium.crypto_pwhash_ALG_ARGON2ID13
  );
}

/**
 * Encrypt the CEK with the access key of one recipient.
 * Format: v1.<random salt, hex>.<encrypted CEK>
 */
export async function wrapCEKForBeneficiary(cek: Uint8Array, accessKey: string): Promise<string> {
  await ensureReady();
  const salt = sodium.randombytes_buf(16);
  return `v1.${bytesToHex(salt)}.${await wrapCEK(cek, deriveBeneficiaryKey(accessKey, salt))}`;
}

/** Throws if the access key is wrong. */
export async function unwrapCEKForBeneficiary(envelope: string, accessKey: string): Promise<Uint8Array> {
  await ensureReady();
  const parts = /^v1\.([0-9a-f]{32})\.([\w-]+)$/.exec(envelope);
  if (!parts) throw new Error(localizeError("unknown_key_format", "Unknown access key format"));
  return unwrapCEK(parts[2], deriveBeneficiaryKey(accessKey, hexToBytes(parts[1])));
}

// ─── Recovery Key (BIP39) ────────────────────────────────────────────────────

/**
 * Generate a new 24-word BIP39 mnemonic recovery key.
 * Returns the mnemonic string; the user must write this down.
 */
export function generateRecoveryMnemonic(): string {
  return generateMnemonic(wordlist, 256); // 256 bits → 24 words
}

/**
 * Validate a BIP39 mnemonic.
 */
export function validateRecoveryMnemonic(mnemonic: string): boolean {
  return validateMnemonic(mnemonic.trim(), wordlist);
}

/**
 * Derive a 32-byte Recovery Encryption Key (REK) from a BIP39 mnemonic.
 * Uses the raw entropy bytes from the mnemonic as the key directly.
 */
export function deriveREKFromMnemonic(mnemonic: string): Uint8Array {
  const entropy = mnemonicToEntropy(mnemonic.trim(), wordlist);
  return entropy.slice(0, 32); // 256-bit mnemonic → 32 bytes of entropy
}

/**
 * Wrap the MEK with the REK → recovery_key_envelope.
 * Stored on the server. Used to recover MEK access when password is forgotten.
 */
export async function wrapMEKWithRecoveryKey(
  mek: Uint8Array,
  mnemonic: string
): Promise<string> {
  const rek = deriveREKFromMnemonic(mnemonic);
  return encryptRaw(mek, rek);
}

/**
 * Unwrap a recovery_key_envelope using the BIP39 mnemonic to recover the MEK.
 */
export async function unwrapMEKWithRecoveryKey(
  envelope: string,
  mnemonic: string
): Promise<Uint8Array> {
  const rek = deriveREKFromMnemonic(mnemonic);
  return decryptRaw(envelope, rek);
}

// ─── File Encryption ──────────────────────────────────────────────────────────

/**
 * Generate a random 32-byte file encryption key.
 * One key per file. Never leaves the client in plaintext.
 */
export async function generateFileKey(): Promise<Uint8Array> {
  await ensureReady();
  return sodium.randombytes_buf(32);
}

/**
 * Encrypt a file in parts, so that a large file does not need much memory.
 * A missing, changed or moved part makes the decryption fail.
 */
export async function startFileEncryption(key: Uint8Array) {
  await ensureReady();
  const { state, header } = sodium.crypto_secretstream_xchacha20poly1305_init_push(key);
  return {
    header: bytesToHex(header),
    encryptPart: (part: Uint8Array, isLast: boolean): Uint8Array =>
      sodium.crypto_secretstream_xchacha20poly1305_push(state, part, null, streamTag(isLast)),
  };
}

export async function startFileDecryption(key: Uint8Array, header: string) {
  await ensureReady();
  const state = sodium.crypto_secretstream_xchacha20poly1305_init_pull(hexToBytes(header), key);
  return (part: Uint8Array, isLast: boolean): Uint8Array => {
    const result = sodium.crypto_secretstream_xchacha20poly1305_pull(state, part, null);
    if (!result || result.tag !== streamTag(isLast)) throw new Error(localizeError("damaged_file", "The file is damaged or not complete"));
    return result.message;
  };
}

function streamTag(isLast: boolean): number {
  return isLast
    ? sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL
    : sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
}

/**
 * Wrap a file key with the vault's CEK so it can be stored in the entry.
 */
export async function wrapFileKey(fileKey: Uint8Array, cek: Uint8Array): Promise<string> {
  return encryptRaw(fileKey, cek);
}

/**
 * Unwrap a wrapped file key using the vault's CEK.
 */
export async function unwrapFileKey(wrapped: string, cek: Uint8Array): Promise<Uint8Array> {
  return decryptRaw(wrapped, cek);
}

// ─── Session Key Storage ─────────────────────────────────────────────────────

const MEK_KEY = "dearones_mek";
const MEK_ENVELOPE_KEY = "dearones_mek_envelope";
const MEK_SALT_KEY = "dearones_mek_salt";
const ARGON2_PARAMS_KEY = "dearones_argon2_params";

export function storeMEK(mek: Uint8Array): void {
  sessionStorage.setItem(MEK_KEY, bytesToHex(mek));
}

export function getMEK(): Uint8Array | null {
  const hex = sessionStorage.getItem(MEK_KEY);
  if (!hex) return null;
  return hexToBytes(hex);
}

export function clearMEK(): void {
  sessionStorage.removeItem(MEK_KEY);
}

/** Store the encrypted MEK envelope so it can be re-unwrapped after a page refresh.
 *  The envelope is already encrypted (wrapped with KEK derived from password) so
 *  localStorage is safe — the raw MEK stays in sessionStorage only. */
export function storeCryptoSession(mekEnvelope: string, mekSalt: string, argon2Params: string): void {
  localStorage.setItem(MEK_ENVELOPE_KEY, mekEnvelope);
  localStorage.setItem(MEK_SALT_KEY, mekSalt);
  localStorage.setItem(ARGON2_PARAMS_KEY, argon2Params);
}

export function getCryptoSession(): { mekEnvelope: string; mekSalt: string; argon2Params: string } | null {
  const mekEnvelope = localStorage.getItem(MEK_ENVELOPE_KEY);
  const mekSalt = localStorage.getItem(MEK_SALT_KEY);
  const argon2Params = localStorage.getItem(ARGON2_PARAMS_KEY);
  if (!mekEnvelope || !mekSalt || !argon2Params) return null;
  return { mekEnvelope, mekSalt, argon2Params };
}

export function clearCryptoSession(): void {
  sessionStorage.removeItem(MEK_KEY);
  localStorage.removeItem(MEK_ENVELOPE_KEY);
  localStorage.removeItem(MEK_SALT_KEY);
  localStorage.removeItem(ARGON2_PARAMS_KEY);
}

// ─── Low-level encryption primitives (XChaCha20-Poly1305) ───────────────────

/**
 * Encrypt raw bytes with a 32-byte key using XChaCha20-Poly1305.
 * Returns base64url(nonce || ciphertext).
 */
async function encryptRaw(plaintext: Uint8Array, key: Uint8Array): Promise<string> {
  await ensureReady();
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);
  const ciphertext = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
    plaintext,
    null,   // no additional data
    null,   // no secret nonce
    nonce,
    key
  );
  return encodePayload(nonce, ciphertext);
}

/**
 * Decrypt a base64url(nonce || ciphertext) payload with a 32-byte key.
 */
async function decryptRaw(payload: string, key: Uint8Array): Promise<Uint8Array> {
  await ensureReady();
  const { nonce, ciphertext } = decodePayload(payload);
  const plaintext = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
    null,   // no secret nonce
    ciphertext,
    null,   // no additional data
    nonce,
    key
  );
  if (!plaintext) throw new Error(localizeError("decryption_failed", "Decryption failed — wrong key or corrupted data"));
  return plaintext;
}

// ─── Encoding helpers ─────────────────────────────────────────────────────────

function encodePayload(nonce: Uint8Array, ciphertext: Uint8Array): string {
  const combined = new Uint8Array(nonce.length + ciphertext.length);
  combined.set(nonce, 0);
  combined.set(ciphertext, nonce.length);
  return bytesToBase64url(combined);
}

function decodePayload(payload: string): { nonce: Uint8Array; ciphertext: Uint8Array } {
  const combined = base64urlToBytes(payload);
  const nonceLen = sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES;
  return {
    nonce: combined.slice(0, nonceLen),
    ciphertext: combined.slice(nonceLen),
  };
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hexToBytes(hex: string): Uint8Array {
  const result = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    result[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return result;
}

function bytesToBase64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

function base64urlToBytes(str: string): Uint8Array {
  const base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "==".slice(0, (4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return new Uint8Array(binary.split("").map((c) => c.charCodeAt(0)));
}

/** Makes the proof of the password that the server asks for before a sensitive change. */
export async function currentAuthKey(password: string): Promise<string> {
  const session = getCryptoSession();
  if (!session) throw new Error(localizeError("session_expired", "Session expired. Please sign in again."));
  const params: Argon2Params = JSON.parse(session.argon2Params);
  return (await derivePasswordKeys(password, session.mekSalt, params)).authKey;
}
