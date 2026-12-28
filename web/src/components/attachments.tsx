"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileIcon, Paperclip, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { PlanLimitNotice, usePlan } from "@/components/plan";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { api } from "@/lib/api";
import {
  downloadFile, formatFileSize, saveBlob, uploadFile,
  type Attachment, type ReadPart,
} from "@/lib/files";
import { cn } from "@/lib/utils";

interface Upload {
  key: string;
  name: string;
  progress: number;
  error?: string;
  controller: AbortController;
}

interface AttachmentsFieldProps {
  vaultId: string;
  cek: Uint8Array;
  value: Attachment[];
  onChange: React.Dispatch<React.SetStateAction<Attachment[]>>;
  onBusyChange: (busy: boolean) => void;
}

/** Uploads files when the user selects them. The server deletes them later if the entry is not saved. */
export function AttachmentsField({ vaultId, cek, value, onChange, onBusyChange }: AttachmentsFieldProps) {
  const t = useTranslations("common.files");
  const noFiles = usePlan()?.limits.max_file_size_mb === 0;
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const controllers = useRef(new Set<AbortController>());

  // A failed upload also blocks the save, so that no file is lost without notice.
  const busy = uploads.length > 0;
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    const running = controllers.current;
    return () => running.forEach((c) => c.abort());
  }, []);

  const update = (key: string, change: Partial<Upload>) =>
    setUploads((prev) => prev.map((u) => (u.key === key ? { ...u, ...change } : u)));
  const remove = (key: string) => setUploads((prev) => prev.filter((u) => u.key !== key));

  async function addFiles(files: FileList | null) {
    const added = Array.from(files ?? []).map((file) => ({
      file,
      upload: { key: crypto.randomUUID(), name: file.name, progress: 0, controller: new AbortController() },
    }));
    setUploads((prev) => [...prev, ...added.map((a) => a.upload)]);
    added.forEach((a) => controllers.current.add(a.upload.controller));

    for (const { file, upload: { key, controller } } of added) {
      try {
        const attachment = await uploadFile(
          file, vaultId, cek, api, (progress) => update(key, { progress }), controller.signal
        );
        onChange((prev) => [...prev, attachment]);
        remove(key);
      } catch (err) {
        if (!controller.signal.aborted) {
          update(key, { error: err instanceof Error ? err.message : t("uploadFailed") });
        }
      } finally {
        controllers.current.delete(controller);
      }
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-text-primary">{t("title")}</p>
      {value.map((a) => (
        <div key={a.id} className="flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2">
          <FileIcon className="h-4 w-4 text-primary flex-shrink-0" />
          <span className="text-sm text-text-primary truncate flex-1">{a.name}</span>
          <span className="text-xs text-text-muted flex-shrink-0">{formatFileSize(a.size)}</span>
          <RemoveButton label={t("remove", { name: a.name })} onClick={() => onChange((prev) => prev.filter((x) => x.id !== a.id))} />
        </div>
      ))}
      {uploads.map((u) => (
        <div key={u.key} className="rounded-md border border-border bg-surface px-3 py-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <FileIcon className="h-4 w-4 text-text-muted flex-shrink-0" />
            <span className="text-sm text-text-primary truncate flex-1">{u.name}</span>
            {!u.error && <span className="text-xs text-text-muted flex-shrink-0">{u.progress}%</span>}
            <RemoveButton
              label={t("cancel", { name: u.name })}
              onClick={() => { u.controller.abort(); remove(u.key); }}
            />
          </div>
          {u.error ? (
            <p className="text-sm text-destructive-700" role="alert">{t("removeToSave", { error: u.error })}</p>
          ) : (
            <div className="h-1 rounded-full bg-surface-muted overflow-hidden">
              <div className="h-full bg-primary transition-all duration-300" style={{ width: `${u.progress}%` }} />
            </div>
          )}
        </div>
      ))}
      {noFiles ? (
        <PlanLimitNotice limit="files" />
      ) : (
        <>
          <button
            type="button"
            className={cn(
              "flex w-full items-center justify-center gap-2 rounded-md border border-dashed px-3 py-4 text-sm font-medium text-text-secondary transition-colors",
              dragging ? "border-primary bg-primary-50" : "border-text-muted hover:border-primary hover:text-text-primary"
            )}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files); }}
          >
            <Paperclip className="h-4 w-4" /> {t("addOrDrop")}
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            aria-label={t("add")}
            onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }}
          />
          <p className="text-sm text-text-muted">{t("encrypted")}</p>
        </>
      )}
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} className="-my-1.5 -mr-2 flex h-10 w-10 flex-shrink-0 items-center justify-center text-text-muted hover:text-destructive" onClick={onClick}>
      <X className="h-4 w-4" aria-hidden />
    </button>
  );
}

interface AttachmentListProps {
  attachments: Attachment[];
  cek: Uint8Array;
  readPart: ReadPart;
}

export function AttachmentList({ attachments, cek, readPart }: AttachmentListProps) {
  const t = useTranslations("common.files");
  return (
    <div className="space-y-2">
      <p className="text-sm text-text-muted">{t("title")}</p>
      {attachments.map((a) => <AttachmentRow key={a.id} attachment={a} cek={cek} readPart={readPart} />)}
    </div>
  );
}

function AttachmentRow({ attachment: a, cek, readPart }: { attachment: Attachment; cek: Uint8Array; readPart: ReadPart }) {
  const t = useTranslations("common.files");
  const [progress, setProgress] = useState<number | null>(null);

  async function handleDownload() {
    setProgress(0);
    try {
      saveBlob(await downloadFile(a, cek, readPart, setProgress), a.name);
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : t("downloadFailed"), variant: "destructive" });
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className="flex items-center gap-3 p-3 rounded-lg border border-border bg-surface">
      <FileIcon className="h-5 w-5 text-primary flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-text-primary truncate">{a.name}</p>
        <p className="text-xs text-text-muted">{formatFileSize(a.size)}</p>
      </div>
      <Button size="sm" variant="outline" disabled={progress !== null} onClick={handleDownload} className="gap-1.5 flex-shrink-0 print:hidden">
        <Download className="h-3.5 w-3.5" /> {progress === null ? t("download") : `${progress}%`}
      </Button>
    </div>
  );
}
