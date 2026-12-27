import test from "node:test";
import assert from "node:assert/strict";
import {
  bytesToHex,
  derivePasswordKeys,
  generateAccessKey,
  generateMEK,
  unwrapCEKForBeneficiary,
  unwrapMEK,
  wrapCEKForBeneficiary,
  wrapMEK,
} from "./crypto.ts";
import { checkAccessKey, checkHint } from "./access-key.ts";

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

test("an access key opens the vault key, also with other capitals, spaces and hyphens", async () => {
  // If this fails, recipients cannot open the vaults that they already have.
  const saved = "v1.44389e9995fe4061c89c84ff5db65145.86R2LDEOA_mn44u6sbi9zAJjq5JDfivB_lhhAxuIQSh7v7R_umgovs87zZPNUIkOAUdNUCMVSZGgYhfFoPXQU9OW6mpEUgrb";
  const cek = new Uint8Array(32).fill(7);
  assert.deepEqual(await unwrapCEKForBeneficiary(saved, " DEMO words only   for–the test "), cek);
  await assert.rejects(unwrapCEKForBeneficiary(saved, "demo words only for the tes"));

  const [a, b] = [await wrapCEKForBeneficiary(cek, "same key"), await wrapCEKForBeneficiary(cek, "same key")];
  assert.notEqual(a.split(".")[1], b.split(".")[1], "each saved key needs its own salt");
});

test("weak access keys and hints with the key are refused", async () => {
  const about = ["Jane Smith", "jane@example.com", "Family"];
  for (const weak of ["fluffy", "password1234567890", "aaaaaaaaaaaaaaaaaaaaaaaa", "Jane Smith 1985 family"]) {
    assert.ok(await checkAccessKey(weak, about), weak);
  }
  const good = await generateAccessKey();
  assert.equal(good.split(" ").length, 6);
  assert.equal(await checkAccessKey(good, about), null);
  assert.equal(await checkAccessKey("đà lạt mùa mưa năm hai nghìn mười", about), null);

  assert.ok(checkHint("green tractor under seven clouds", "Think of the TRACTOR!"));
  assert.ok(checkHint("đà lạt mùa mưa", "đà-lạt-mùa-mưa"));
  assert.equal(checkHint("green tractor under seven clouds", "In the blue envelope"), null);
});
