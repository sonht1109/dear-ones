import {
  generateFileKey,
  startFileDecryption,
  startFileEncryption,
  unwrapFileKey,
  wrapFileKey,
} from "./crypto.ts";

// These values are part of the file format, see api/internal/services/files.go.
const PART_BYTES = 4 * 1024 * 1024;
const PART_OVERHEAD = 17;

/** An entry keeps this list encrypted, in its "attachments" field. */
export interface Attachment {
  id: string;
  name: string;
  size: number;
  header: string;
  wrapped_key: string;
}

export type ReadPart = (fileId: string, part: number) => Promise<Uint8Array>;
export type OnProgress = (percent: number) => void;

export interface FileUploader {
  createFile(vaultId: string, encryptedSize: number): Promise<{ id: string }>;
  writeFilePart(fileId: string, part: number, data: Uint8Array, signal?: AbortSignal): Promise<void>;
}

function partCount(size: number): number {
  return Math.max(1, Math.ceil(size / PART_BYTES));
}

export function parseAttachments(entry: Record<string, string> | undefined): Attachment[] {
  if (!entry?.attachments) return [];
  try {
    return JSON.parse(entry.attachments) as Attachment[];
  } catch {
    return [];
  }
}

export async function uploadFile(
  file: File, vaultId: string, cek: Uint8Array, server: FileUploader, onProgress?: OnProgress, signal?: AbortSignal
): Promise<Attachment> {
  signal?.throwIfAborted();
  const parts = partCount(file.size);
  const { id } = await server.createFile(vaultId, file.size + parts * PART_OVERHEAD);
  const key = await generateFileKey();
  const { header, encryptPart } = await startFileEncryption(key);
  for (let i = 0; i < parts; i++) {
    const plain = new Uint8Array(await file.slice(i * PART_BYTES, (i + 1) * PART_BYTES).arrayBuffer());
    await server.writeFilePart(id, i, encryptPart(plain, i === parts - 1), signal);
    signal?.throwIfAborted();
    onProgress?.(Math.round(((i + 1) / parts) * 100));
  }
  return { id, name: file.name, size: file.size, header, wrapped_key: await wrapFileKey(key, cek) };
}

export async function downloadFile(
  attachment: Attachment, cek: Uint8Array, readPart: ReadPart, onProgress?: OnProgress
): Promise<Blob> {
  const key = await unwrapFileKey(attachment.wrapped_key, cek);
  const decryptPart = await startFileDecryption(key, attachment.header);
  const parts = partCount(attachment.size);
  const plain: BlobPart[] = [];
  for (let i = 0; i < parts; i++) {
    plain.push(decryptPart(await readPart(attachment.id, i), i === parts - 1) as BlobPart);
    onProgress?.(Math.round(((i + 1) / parts) * 100));
  }
  return new Blob(plain, { type: "application/octet-stream" });
}

/** Copy files to another vault. The content stays the same, only the file keys need the new vault key. */
export async function copyAttachments(
  attachments: Attachment[], fromCek: Uint8Array, toCek: Uint8Array, copyFile: (id: string) => Promise<{ id: string }>
): Promise<Attachment[]> {
  const copies: Attachment[] = [];
  for (const a of attachments) {
    const key = await unwrapFileKey(a.wrapped_key, fromCek);
    copies.push({ ...a, id: (await copyFile(a.id)).id, wrapped_key: await wrapFileKey(key, toCek) });
  }
  return copies;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  // Some browsers start the download later.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
