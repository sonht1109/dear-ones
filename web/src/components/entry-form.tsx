"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { AttachmentsField } from "@/components/attachments";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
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
    <form onSubmit={handleSubmit} className="space-y-5">
      <Input
        label={t("form.name")}
        placeholder={titlePlaceholder}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        required
      />
      {fieldDefs.map((f) =>
        f.type === "textarea" ? (
          <Textarea
            key={f.key}
            id={`entry-${f.key}`}
            label={f.label}
            placeholder={f.placeholder}
            value={values[f.key] ?? ""}
            onChange={(e) => setValue(f.key, e.target.value)}
          />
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
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("form.removeField")}
            className="h-11 flex-shrink-0 hover:bg-destructive-50 hover:text-destructive"
            onClick={() => setCustomFields((prev) => prev.filter((x) => x.id !== f.id))}
          >
            <X className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setCustomFields((prev) => [...prev, { id: crypto.randomUUID(), label: "", value: "" }])}
      >
        <Plus className="h-4 w-4" aria-hidden /> {t("form.addField")}
      </Button>
      <AttachmentsField
        vaultId={vaultId}
        cek={cek}
        value={attachments}
        onChange={setAttachments}
        onBusyChange={setUploading}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>{tc("cancel")}</Button>
        <Button type="submit" loading={isLoading} disabled={uploading}>
          {entry ? tc("saveChanges") : t("form.save")}
        </Button>
      </div>
    </form>
  );
}
