"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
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
  submitLabel, cancelLabel = "Cancel", initialHint = "", about, disabled, onSubmit, onCancel,
}: AccessKeyFormProps) {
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
      toast({ title: "Access key copied" });
    } catch {
      toast({ title: "Copy failed. Select the text and copy it.", variant: "destructive" });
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
        repeat: normalizeAccessKey(repeat) === key ? undefined : "The two keys are different.",
        hint: checkHint(key, hint) ?? undefined,
      };
      if (found.key || found.repeat || found.hint) {
        setErrors(found);
        return;
      }
      await onSubmit(key, hint.trim());
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : "The key was not saved. Try again." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" autoComplete="off">
      <div>
        <Input
          id={`${id}-key`}
          label="Access key"
          type="text"
          className="font-mono"
          autoCapitalize="none"
          spellCheck={false}
          value={accessKey}
          onChange={(e) => setAccessKey(e.target.value)}
          error={errors.key}
          hint="Write this key on paper now. You cannot see it again later. You can also type your own key."
        />
        <div className="flex gap-2 mt-1">
          <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={copy} disabled={!accessKey}>
            <Copy className="h-3.5 w-3.5" /> Copy
          </Button>
          <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={suggest}>
            <RefreshCw className="h-3.5 w-3.5" /> New suggestion
          </Button>
        </div>
      </div>
      <Input
        id={`${id}-repeat`}
        label="Type the key again"
        type="text"
        className="font-mono"
        autoCapitalize="none"
        spellCheck={false}
        value={repeat}
        onChange={(e) => setRepeat(e.target.value)}
        error={errors.repeat}
        hint="Read it from your paper. This finds writing mistakes."
      />
      <Input
        id={`${id}-hint`}
        label="Hint (optional)"
        type="text"
        maxLength={MAX_HINT_LENGTH}
        placeholder="e.g. It is in the blue envelope in my desk"
        value={hint}
        onChange={(e) => setHint(e.target.value)}
        error={errors.hint}
        hint="Only for this person and this vault. It is not encrypted, so do not write the key here."
      />
      {errors.form && <p className="text-xs text-destructive" role="alert">{errors.form}</p>}
      <div className="flex gap-2 justify-end pt-1">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>{cancelLabel}</Button>
        <Button type="submit" size="sm" loading={saving} disabled={disabled || !accessKey.trim() || !repeat.trim()}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
