import test from "node:test";
import assert from "node:assert/strict";
import {
  bytesToHex,
  derivePasswordKeys,
  generateMEK,
  unwrapMEK,
  wrapMEK,
} from "./crypto.ts";

const SALT = "000102030405060708090a0b0c0d0e0f";
const PARAMS = { memory: 65536, iterations: 3, parallelism: 4, key_length: 32 };

test("the keys stay the same between versions", async () => {
  const { kek, authKey } = await derivePasswordKeys("demo-Passphrase-2026", SALT);
  // If this fails, existing accounts cannot log in.
  assert.equal(authKey, "5009965ef00885b4ebb4c86d3e5d98cb964ab884b769e3c0dfe5f06f3aacbb07");
  assert.equal(bytesToHex(kek), "a00f7dc374c9580e53ff34b0dd4c51513b6928680d00013016d7064ed7e9ecfe");
});

test("the auth key cannot open the vault", async () => {
  const { kek, authKey } = await derivePasswordKeys("demo-Passphrase-2026", SALT);
  const mek = await generateMEK();
  const envelope = await wrapMEK(mek, kek);
  assert.deepEqual(await unwrapMEK(envelope, kek), mek);
  await assert.rejects(unwrapMEK(envelope, Uint8Array.from(Buffer.from(authKey, "hex"))));
});

test("the same accented password from different keyboards gives the same keys", async () => {
  const a = await derivePasswordKeys("mật khẩu của tôi".normalize("NFC"), SALT);
  const b = await derivePasswordKeys("mật khẩu của tôi".normalize("NFD"), SALT);
  assert.equal(a.authKey, b.authKey);
});

test("weak settings from the server are refused", async () => {
  await assert.rejects(derivePasswordKeys("x", SALT, { ...PARAMS, memory: 8 }));
  await assert.rejects(derivePasswordKeys("x", SALT, { ...PARAMS, iterations: 1 }));
  await assert.rejects(derivePasswordKeys("x", "", PARAMS));
});
