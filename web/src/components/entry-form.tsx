"use client";

import { useState } from "react";
import { PlusCircle, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { AttachmentsField } from "@/components/attachments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { api, APIError } from "@/lib/api";
import { encryptObject } from "@/lib/crypto";
import { getFieldsForType, parseCustomFields } from "@/lib/entry-fields";
import { parseAttachments, type Attachment } from "@/lib/files";
import type { EntryType } from "@/types";

interface EntryFormProps {
  vaultId: string;
  cek: Uint8Array;
  type: EntryType;
  /** Without an entry, the form adds a new one. */
  entry?: { id: string; data: Record<string, string> };
  titlePlaceholder?: string;
  onDone: () => void;
  onCancel: () => void;
}

export function EntryForm({ vaultId, cek, type, entry, titlePlaceholder, onDone, onCancel }: EntryFormProps) {
  const t = useTranslations("entries");
  const tc = useTranslations("common");
  const [title, setTitle] = useState(entry?.data.title ?? "");
  const [values, setValues] = useState<Record<string, string>>(entry?.data ?? {});
  const [customFields, setCustomFields] = useState(() =>
    parseCustomFields(entry?.data ?? {}).map((f) => ({ ...f, id: crypto.randomUUID() }))
  );
  const [attachments, setAttachments] = useState<Attachment[]>(() => parseAttachments(entry?.data));
  const [uploading, setUploading] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const fieldDefs = getFieldsForType(type, t);
  const setValue = (key: string, value: string) => setValues((prev) => ({ ...prev, [key]: value }));
  const setCustomField = (id: string, change: { label?: string; value?: string }) =>
    setCustomFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...change } : f)));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || uploading) return;
    if (type === "file" && attachments.length === 0) {
      toast({ title: t("form.needFile"), variant: "destructive" });
      return;
    }
    setIsLoading(true);
    try {
      const data: Record<string, string> = { type, title };
      for (const { key } of fieldDefs) {
        if (values[key]) data[key] = values[key];
      }
      const custom = customFields.filter((f) => f.label.trim()).map(({ label, value }) => ({ label, value }));
      if (custom.length > 0) data.custom_fields = JSON.stringify(custom);
      if (attachments.length > 0) data.attachments = JSON.stringify(attachments);

      const encrypted_data = await encryptObject(data, cek);
      const file_ids = attachments.map((a) => a.id);
      if (entry) await api.updateEntry(vaultId, entry.id, { title, encrypted_data, file_ids });
      else await api.createEntry(vaultId, { entry_type: type, title, encrypted_data, file_ids });
      toast({ title: entry ? t("form.updated") : t("form.added"), variant: "success" });
      onDone();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("form.failed"), variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <Input
        label={t("form.name")}
        placeholder={titlePlaceholder}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        required
      />
      {fieldDefs.map((f) =>
        f.type === "textarea" ? (
          <div key={f.key} className="flex flex-col gap-1">
            <label htmlFor={`entry-${f.key}`} className="text-xs font-medium text-text-secondary">{f.label}</label>
            <textarea
              id={`entry-${f.key}`}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 min-h-[80px] resize-y"
              placeholder={f.placeholder}
              value={values[f.key] ?? ""}
              onChange={(e) => setValue(f.key, e.target.value)}
            />
          </div>
        ) : (
          <Input
            key={f.key}
            label={f.label}
            type={f.type}
            placeholder={f.placeholder}
            value={values[f.key] ?? ""}
            onChange={(e) => setValue(f.key, e.target.value)}
          />
        )
      )}
      {customFields.map((f) => (
        <div key={f.id} className="flex gap-2 items-end">
          <div className="flex-1">
            <Input
              label={t("form.fieldName")}
              placeholder={t("form.fieldNamePlaceholder")}
              value={f.label}
              onChange={(e) => setCustomField(f.id, { label: e.target.value })}
            />
          </div>
          <div className="flex-1">
            <Input label={t("form.value")} value={f.value} onChange={(e) => setCustomField(f.id, { value: e.target.value })} />
          </div>
          <button
            type="button"
            aria-label={t("form.removeField")}
            className="mb-1 text-text-muted hover:text-destructive"
            onClick={() => setCustomFields((prev) => prev.filter((x) => x.id !== f.id))}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="flex items-center gap-1.5 text-xs text-primary hover:text-primary/80 font-medium"
        onClick={() => setCustomFields((prev) => [...prev, { id: crypto.randomUUID(), label: "", value: "" }])}
      >
        <PlusCircle className="w-3.5 h-3.5" /> {t("form.addField")}
      </button>
      <AttachmentsField
        vaultId={vaultId}
        cek={cek}
        value={attachments}
        onChange={setAttachments}
        onBusyChange={setUploading}
      />
      <div className="flex gap-2 justify-end pt-1">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>{tc("cancel")}</Button>
        <Button type="submit" size="sm" loading={isLoading} disabled={uploading}>
          {entry ? tc("saveChanges") : t("form.save")}
        </Button>
      </div>
    </form>
  );
}
