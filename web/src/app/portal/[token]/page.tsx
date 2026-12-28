"use client";

import { RecipientFrame, useAppName } from "@/components/recipient-frame";
import { DeliveredVault } from "@/components/delivered-vault";
import { useState, useEffect } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { useParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Download, Heart, Lock, Printer } from "lucide-react";
import { APIError } from "@/lib/api";

// Portal calls use plain fetch — no auth headers, no shared token state
const PORTAL_BASE = process.env.NEXT_PUBLIC_API_URL ?? "/api/v1";

async function portalFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${PORTAL_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    credentials: "include",
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json();
  if (!res.ok) {
    const err = body?.error;
    throw new APIError(err?.code ?? "unknown", err?.message ?? "An unexpected error occurred", res.status);
  }
  return body.data as T;
}
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/input";
import { unwrapCEKForBeneficiary, decryptObject, decrypt } from "@/lib/crypto";
import { getEntryFields } from "@/lib/entry-fields";
import { parseAttachments, saveBlob } from "@/lib/files";
import type { EntryType } from "@/types";

type PortalState =
  | "verifying"
  | "unlock"
  | "loading_vaults"
  | "vaults"
  | "error";

export default function PortalPage() {
  const t = useTranslations("portal");
  const params = useParams<{ token: string }>();
  const { appName } = useAppName();
  const [state, setState] = useState<PortalState>("verifying");
  const [errorMsg, setErrorMsg] = useState("");
  const [vaultData, setVaultData] = useState<{
    vault: { id: string; name: string; description?: string; cek_envelope: string; delivery_message_enc?: string };
    beneficiary_cek_envelope: string;
    expires_at: string;
    entries: Array<{ id: string; entry_type: string; encrypted_data: string }>;
  } | null>(null);
  const [decryptedEntries, setDecryptedEntries] = useState<Record<string, object>>({});
  const [deliveryMessage, setDeliveryMessage] = useState<string | null>(null);
  const [cek, setCek] = useState<Uint8Array | null>(null);
  const [sharedSecret, setSharedSecret] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  const verifyMutation = useMutation({
    mutationFn: () => portalFetch<{ verified: boolean; access_token: string; hint?: string }>("/portal/verify", {
      method: "POST",
      body: JSON.stringify({ token: params.token }),
    }),
    onSuccess: (data) => {
      if (data.hint) setHint(data.hint);
      setState("unlock");
    },
    onError: (err) => {
      setErrorMsg(err instanceof APIError ? err.message : t("delivery.invalidLink"));
      setState("error");
    },
  });

  useEffect(() => {
    verifyMutation.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUnlock = async () => {
    if (!sharedSecret.trim()) return;
    setUnlocking(true);
    setErrorMsg("");
    try {
      const vault = await portalFetch<{
        vault: { id: string; name: string; description?: string; cek_envelope: string; delivery_message_enc?: string };
        beneficiary_cek_envelope: string;
        expires_at: string;
      }>(`/portal/vault?token=${encodeURIComponent(params.token)}`);
      const entries = await portalFetch<Array<{
        id: string;
        entry_type: string;
        encrypted_data: string;
      }>>(`/portal/entries?token=${encodeURIComponent(params.token)}`);

      // Unwrap CEK using the shared secret (derives BAK internally via Argon2id)
      let cek: Uint8Array;
      try {
        cek = await unwrapCEKForBeneficiary(vault.beneficiary_cek_envelope, sharedSecret);
      } catch {
        setErrorMsg(t("delivery.wrongKey"));
        return;
      }
      setCek(cek);

      // Decrypt delivery message if present
      if (vault.vault.delivery_message_enc) {
        try {
          const msg = await decrypt(vault.vault.delivery_message_enc, cek);
          setDeliveryMessage(msg);
        } catch {
          setDeliveryMessage(null);
        }
      }

      // Decrypt all entries
      const decrypted: Record<string, object> = {};
      for (const entry of entries) {
        try {
          decrypted[entry.id] = await decryptObject(entry.encrypted_data, cek);
        } catch {
          decrypted[entry.id] = { _error: t("delivery.badEntry") };
        }
      }

      setVaultData({ ...vault, entries: entries });
      setDecryptedEntries(decrypted);
      setState("vaults");
    } catch (err) {
      setErrorMsg(err instanceof APIError ? err.message : t("delivery.loadFailed"));
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <RecipientFrame label={t("delivery.header")} footer={t("delivery.footer", { appName })}>
      {state === "verifying" && (
        <p role="status" className="text-center text-base text-text-secondary">{t("delivery.verifying")}</p>
      )}

      {state === "error" && <ErrorState message={errorMsg} />}

      {state === "unlock" && (
        <UnlockForm
          sharedSecret={sharedSecret}
          onSecretChange={setSharedSecret}
          onUnlock={handleUnlock}
          loading={unlocking}
          error={errorMsg}
          hint={hint}
        />
      )}

      {state === "vaults" && vaultData && cek && (
        <VaultView
          vault={vaultData.vault}
          entries={vaultData.entries}
          decryptedEntries={decryptedEntries}
          deliveryMessage={deliveryMessage}
          expiresAt={vaultData.expires_at}
          cek={cek}
          accessToken={params.token}
        />
      )}
    </RecipientFrame>
  );
}

function UnlockForm({
  sharedSecret,
  onSecretChange,
  onUnlock,
  loading,
  error,
  hint,
}: {
  sharedSecret: string;
  onSecretChange: (v: string) => void;
  onUnlock: () => void;
  loading: boolean;
  error?: string;
  hint?: string | null;
}) {
  const t = useTranslations("portal");
  const tc = useTranslations("common");
  return (
    <div className="mx-auto max-w-md">
      <Heart className="h-9 w-9 fill-accent text-accent" aria-hidden />
      <h1 className="mt-4 text-2xl font-bold text-text-primary sm:text-3xl">{t("delivery.title")}</h1>
      <p className="mt-3 text-base text-text-secondary">{t("delivery.intro")}</p>

      <form
        className="mt-8 space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          onUnlock();
        }}
      >
        {hint && (
          <div className="rounded-lg bg-surface-muted px-4 py-3">
            <p className="text-sm text-text-secondary">{t("delivery.hintTitle")}</p>
            <p className="mt-0.5 text-base font-semibold text-text-primary [overflow-wrap:anywhere]">{hint}</p>
          </div>
        )}
        <PasswordInput
          label={tc("accessKey.label")}
          placeholder={t("delivery.keyPlaceholder")}
          hint={t("delivery.keyHint")}
          error={error}
          autoComplete="off"
          value={sharedSecret}
          onChange={(e) => onSecretChange(e.target.value)}
        />
        <Button type="submit" size="lg" className="w-full" loading={loading} disabled={!sharedSecret.trim()}>
          {t("delivery.unlock")}
        </Button>
      </form>

      <p className="mt-6 text-sm text-text-secondary">{t("delivery.noKey")}</p>
      <p className="mt-6 flex items-start gap-2.5 border-t border-border pt-5 text-sm text-text-muted">
        <Lock className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
        {t("delivery.encrypted")}
      </p>
    </div>
  );
}

function VaultView({
  vault,
  entries,
  decryptedEntries,
  deliveryMessage,
  expiresAt,
  cek,
  accessToken,
}: {
  vault: { id: string; name: string; description?: string };
  entries: Array<{ id: string; entry_type: string; encrypted_data: string }>;
  decryptedEntries: Record<string, object>;
  deliveryMessage: string | null;
  expiresAt: string;
  cek: Uint8Array;
  accessToken: string;
}) {
  const t = useTranslations("portal");
  const tEntries = useTranslations("entries");
  const { formatDate } = useFormat();
  const [printing, setPrinting] = useState(false);

  const handlePrint = () => {
    flushSync(() => setPrinting(true));
    window.print();
    setPrinting(false);
  };

  const handleDownloadJSON = () => {
    const exportedEntries = entries
      .map((entry) => {
        const d = decryptedEntries[entry.id] as Record<string, string> | undefined;
        if (!d || d._error) return null;
        return {
          type: entry.entry_type,
          title: d.title,
          fields: getEntryFields(entry.entry_type as EntryType, d, tEntries).map(({ label, value }) => ({ label, value })),
          files: parseAttachments(d).map((a) => a.name),
        };
      })
      .filter(Boolean);

    const payload = {
      vault: vault.name,
      description: vault.description ?? null,
      exported_at: new Date().toISOString().slice(0, 10),
      expires_at: expiresAt,
      entries: exportedEntries,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    saveBlob(blob, `${vault.name.replace(/[^a-z0-9]/gi, "-").toLowerCase()}-vault.json`);
  };

  return (
    <DeliveredVault
      name={vault.name}
      description={vault.description}
      message={deliveryMessage}
      entries={entries}
      decryptedEntries={decryptedEntries}
      cek={cek}
      readPart={(id, part) => api.readPortalFilePart(id, part, accessToken)}
      printing={printing}
    >
      <section className="rounded-lg bg-warning-50 px-5 py-5 print:hidden sm:px-8 sm:py-6">
        <h2 className="text-lg font-bold text-text-primary">{t("delivery.saveTitle")}</h2>
        <p className="mt-1 max-w-[65ch] text-base text-text-primary">
          {t.rich("delivery.expires", { date: formatDate(expiresAt), b: (c) => <strong>{c}</strong> })}
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button className="h-11" onClick={handlePrint}>
            <Printer className="h-4 w-4" aria-hidden />
            {t("delivery.print")}
          </Button>
          <Button variant="outline" className="h-11" onClick={handleDownloadJSON}>
            <Download className="h-4 w-4" aria-hidden />
            {t("delivery.saveJson")}
          </Button>
        </div>
        <p className="mt-3 text-sm text-text-secondary">{t("delivery.filesNote")}</p>
      </section>
    </DeliveredVault>
  );
}

function ErrorState({ message }: { message: string }) {
  const t = useTranslations("portal");
  return (
    <div className="mx-auto max-w-md">
      <h1 className="text-2xl font-bold text-text-primary">{t("linkUnavailable")}</h1>
      <p role="alert" className="mt-3 text-base text-text-primary">{message}</p>
      <p className="mt-3 text-base text-text-secondary">{t("delivery.errorHelp")}</p>
    </div>
  );
}
