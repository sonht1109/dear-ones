import test from "node:test";
import assert from "node:assert/strict";
import { generateMEK, startFileDecryption } from "./crypto.ts";
import { copyAttachments, downloadFile, uploadFile } from "./files.ts";

const MiB = 1024 * 1024;

function fakeServer() {
  const files = new Map();
  return {
    files,
    async createFile(_vaultId, size) {
      const id = String(files.size);
      files.set(id, { size, parts: [] });
      return { id };
    },
    async writeFilePart(id, part, data) { files.get(id).parts[part] = data; },
    read: async (id, part) => files.get(id).parts[part],
  };
}

function testFile(size) {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 997) bytes[i] = i % 251;
  return { bytes, file: new File([bytes], "photo.jpg") };
}

test("files of all sizes stay the same", async () => {
  const server = fakeServer();
  const cek = await generateMEK();
  for (const [size, parts] of [[0, 1], [10, 1], [4 * MiB, 1], [4 * MiB + 1, 2], [9 * MiB, 3]]) {
    const { bytes, file } = testFile(size);
    const attachment = await uploadFile(file, "vault", cek, server);
    const stored = server.files.get(attachment.id);
    assert.equal(stored.parts.length, parts);
    assert.equal(stored.parts.reduce((n, p) => n + p.length, 0), stored.size);
    const blob = await downloadFile(attachment, cek, server.read);
    assert.ok(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(bytes)), `size ${size}`);
  }
});

test("a changed file does not open", async () => {
  const server = fakeServer();
  const cek = await generateMEK();
  const attachment = await uploadFile(testFile(9 * MiB).file, "vault", cek, server);
  const [a, b, c] = server.files.get(attachment.id).parts;
  const flipped = Uint8Array.from(b);
  flipped[100] ^= 1;

  const open = (parts, change = {}) =>
    downloadFile({ ...attachment, ...change }, cek, async (_id, part) => parts[part]);
  await open([a, b, c]);
  await assert.rejects(open([a, flipped, c]), /damaged/);
  await assert.rejects(open([b, a, c]), /damaged/);
  await assert.rejects(open([a, b], { size: 8 * MiB }), /damaged/);
  await assert.rejects(downloadFile(attachment, await generateMEK(), server.read));
});

test("a copy opens only with the key of the new vault", async () => {
  const server = fakeServer();
  const [from, to] = [await generateMEK(), await generateMEK()];
  const attachment = await uploadFile(testFile(10).file, "vault", from, server);
  const [copy] = await copyAttachments([attachment], from, to, async (id) => {
    server.files.set("copy", server.files.get(id));
    return { id: "copy" };
  });
  assert.equal(copy.id, "copy");
  assert.equal((await downloadFile(copy, to, server.read)).size, 10);
  await assert.rejects(downloadFile(copy, from, server.read));
});

test("the file format stays the same between versions", async () => {
  const decryptPart = await startFileDecryption(new Uint8Array(32).fill(7), "b5a37a259be80559890993a07063ef4bb87d3db49f069ed1");
  // If this fails, existing files cannot be opened.
  assert.equal(Buffer.from(decryptPart(Buffer.from("8e79ae8f927e3d1387102fcbf6fe68dcc3b827096f18", "hex"), false)).toString(), "Dear ");
  assert.equal(Buffer.from(decryptPart(Buffer.from("d6ec86ebbfe0d61cc271634dc602c3343b12f2e54e", "hex"), true)).toString(), "Ones");
});
