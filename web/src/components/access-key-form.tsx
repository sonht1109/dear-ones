"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { checkAccessKey, checkHint } from "@/lib/access-key";
import { generateAccessKey, normalizeAccessKey } from "@/lib/crypto";
import { useAuthStore } from "@/store/auth";

export const MAX_HINT_LENGTH = 200;

interface AccessKeyFormProps {
  submitLabel: string;
  cancelLabel?: string;
  initialHint?: string;
  /** Names and other facts that must not be the key. */
  about: string[];
  disabled?: boolean;
  onSubmit: (accessKey: string, hint: string) => Promise<void>;
  onCancel: () => void;
}

/** Sets the access key and the hint of one recipient for one vault. */
export function AccessKeyForm({
  submitLabel, cancelLabel, initialHint = "", about, disabled, onSubmit, onCancel,
}: AccessKeyFormProps) {
  const t = useTranslations("common.accessKey");
  const tc = useTranslations("common");
  const id = useId();
  const ownerName = useAuthStore((s) => s.user?.display_name) ?? "";
  const [suggestion, setSuggestion] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [repeat, setRepeat] = useState("");
  const [hint, setHint] = useState(initialHint);
  const [errors, setErrors] = useState<{ key?: string; repeat?: string; hint?: string; form?: string }>({});
  const [saving, setSaving] = useState(false);

  const suggest = useCallback(async () => {
    const next = await generateAccessKey();
    setSuggestion(next);
    setAccessKey(next);
    setRepeat("");
    setErrors({});
  }, []);

  useEffect(() => { void suggest(); }, [suggest]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(accessKey);
      toast({ title: t("copied") });
    } catch {
      toast({ title: t("copyFailed"), variant: "destructive" });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const key = normalizeAccessKey(accessKey);
      const found = {
        key: key === suggestion ? undefined : (await checkAccessKey(key, [...about, ownerName])) ?? undefined,
        repeat: normalizeAccessKey(repeat) === key ? undefined : t("different"),
        hint: checkHint(key, hint) ?? undefined,
      };
      if (found.key || found.repeat || found.hint) {
        setErrors(found);
        return;
      }
      await onSubmit(key, hint.trim());
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : t("notSaved") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" autoComplete="off">
      <div>
        <Input
          id={`${id}-key`}
          label={t("label")}
          type="text"
          className="font-mono"
          autoCapitalize="none"
          spellCheck={false}
          value={accessKey}
          onChange={(e) => setAccessKey(e.target.value)}
          error={errors.key}
          hint={t("help")}
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={copy} disabled={!accessKey}>
            <Copy className="h-4 w-4" aria-hidden /> {tc("copy")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={suggest}>
            <RefreshCw className="h-4 w-4" aria-hidden /> {t("suggest")}
          </Button>
        </div>
      </div>
      <Input
        id={`${id}-repeat`}
        label={t("repeat")}
        type="text"
        className="font-mono"
        autoCapitalize="none"
        spellCheck={false}
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
        error={errors.repeat}
        hint={t("repeatHelp")}
      />
      <Input
        id={`${id}-hint`}
        label={t("hint")}
        type="text"
        maxLength={MAX_HINT_LENGTH}
        placeholder={t("hintPlaceholder")}
        value={hint}
        onChange={(e) => setHint(e.target.value)}
        error={errors.hint}
        hint={t("hintHelp")}
      />
      {errors.form && <p className="text-sm text-destructive-700" role="alert">{errors.form}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>{cancelLabel ?? tc("cancel")}</Button>
        <Button type="submit" loading={saving} disabled={disabled || !accessKey.trim() || !repeat.trim()}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
