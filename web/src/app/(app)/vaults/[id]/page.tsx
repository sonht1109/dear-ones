"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal, flushSync } from "react-dom";
import DOMPurify from "dompurify";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Copy,
  Download,
  Eye,
  GripVertical,
  History,
  Key,
  LockKeyhole,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Square,
  Star,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { api, APIError } from "@/lib/api";
import { EntryContent, EntryFields } from "@/components/entry-content";
import { DeliveredVault } from "@/components/delivered-vault";
import { PublicHeader, useAppName } from "@/components/public-frame";
import { EntryForm } from "@/components/entry-form";
import { EntryTypeIcon } from "@/components/entry-type-icon";
import { copyAttachments, parseAttachments, saveBlob } from "@/lib/files";
import { AccessKeyForm, MAX_HINT_LENGTH } from "@/components/access-key-form";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Input, PasswordInput, Select } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, listClass, PageHeader, SectionHeading } from "@/components/ui/page";
import { toast } from "@/components/ui/toaster";
import { getMEK, getCryptoSession, storeMEK, derivePasswordKeys, unwrapMEK, unwrapCEK, encryptObject, decryptObject, wrapCEKForBeneficiary } from "@/lib/crypto";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn } from "@/lib/utils";
import { useFormat } from "@/i18n/use-format";
import type { Vault, VaultEntry, EntryType, VaultEntryVersion } from "@/types";

export default function VaultDetailPage() {
  const t = useTranslations("vault");
  const tc = useTranslations("common");
  const tv = useTranslations("vaults");
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [cek, setCek] = useState<Uint8Array | null>(null);
  const [decryptedEntries, setDecryptedEntries] = useState<Record<string, object>>({});
  const [showAddEntry, setShowAddEntry] = useState(false);
  const [editingVault, setEditingVault] = useState(searchParams.get("edit") === "true");
  const [expandedEntry, setExpandedEntry] = useState<string | null>(null);
  const [showAssignBeneficiary, setShowAssignBeneficiary] = useState(false);
  const [collapsedVaultGroups, setCollapsedVaultGroups] = useState<Set<string>>(
    () => new Set(VAULT_ENTRY_GROUPS.map((g) => g.type))
  );
  const toggleVaultGroup = (type: string) =>
    setCollapsedVaultGroups((prev) => {
      const next = new Set(prev);
      next.has(type) ? next.delete(type) : next.add(type);
      return next;
    });
  const [deliveryMessage, setDeliveryMessage] = useState<string | null>(null);
  const [editingMessage, setEditingMessage] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [localEntries, setLocalEntries] = useState<VaultEntry[]>([]);
  const dragItemId = useRef<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<"move" | "copy" | null>(null);
  const [locked, setLocked] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState("");
  const [unlockLoading, setUnlockLoading] = useState(false);

  const { data: vault, isLoading } = useQuery({
    queryKey: ["vault", params.id],
    queryFn: () => api.getVault(params.id) as Promise<Vault>,
  });

  const { data: entries } = useQuery({
    queryKey: ["entries", params.id],
    queryFn: () => api.listEntries(params.id) as Promise<VaultEntry[]>,
    enabled: !!vault,
  });

  const { data: vaultBeneficiaries } = useQuery({
    queryKey: ["vault-beneficiaries", params.id],
    queryFn: () => api.getVaultBeneficiaries(params.id),
    enabled: !!vault,
  });

  // Keep localEntries in sync with server data
  useEffect(() => {
    if (entries) setLocalEntries(entries);
  }, [entries]);

  const handleDrop = useCallback(async (groupType: string, targetId: string) => {
    const sourceId = dragItemId.current;
    setDragOverId(null);
    if (!sourceId || sourceId === targetId) return;

    const groupItems = localEntries
      .filter((e) => e.entry_type === groupType)
      .sort((a, b) => (a.is_favorite === b.is_favorite ? a.sort_order - b.sort_order : a.is_favorite ? -1 : 1));

    const sourceIdx = groupItems.findIndex((e) => e.id === sourceId);
    const targetIdx = groupItems.findIndex((e) => e.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;

    const reordered = [...groupItems];
    const [moved] = reordered.splice(sourceIdx, 1);
    reordered.splice(targetIdx, 0, moved);

    const updated = reordered.map((e, i) => ({ ...e, sort_order: i }));
    setLocalEntries((prev) => [
      ...prev.filter((e) => e.entry_type !== groupType),
      ...updated,
    ]);

    for (const item of updated) {
      const original = groupItems.find((e) => e.id === item.id);
      if (original && original.sort_order !== item.sort_order) {
        api.updateEntry(params.id, item.id, { sort_order: item.sort_order }).catch(() => {});
      }
    }
  }, [localEntries, params.id]);

  // When locked and no crypto session exists, redirect to full login
  useEffect(() => {
    if (!locked) return;
    if (!getCryptoSession()) {
      router.replace(`/login?return=${encodeURIComponent(`/vaults/${params.id}`)}`);
    }
  }, [locked, router, params.id]);

  // Derive CEK from vault envelope
  useEffect(() => {
    if (!vault?.cek_envelope) return;
    const mek = getMEK();
    if (!mek) {
      setLocked(true);
      return;
    }
    unwrapCEK(vault.cek_envelope, mek)
      .then(async (resolvedCek) => {
        setCek(resolvedCek);
        if (vault.delivery_message_enc) {
          try {
            const { decrypt } = await import("@/lib/crypto");
            const msg = await decrypt(vault.delivery_message_enc, resolvedCek);
            setDeliveryMessage(msg);
          } catch {
            setDeliveryMessage(null);
          }
        }
      })
      .catch(() => {
        toast({ title: t("toast.decryptVaultFailed"), variant: "destructive" });
      });
  }, [vault, router, t]);

  // Decrypt entries as they come in
  useEffect(() => {
    if (!cek || !entries) return;
    const run = async () => {
      const decrypted: Record<string, object> = {};
      for (const entry of entries) {
        try {
          decrypted[entry.id] = await decryptObject(entry.encrypted_data, cek);
        } catch {
          decrypted[entry.id] = { _error: t("entry.couldNotDecrypt") };
        }
      }
      setDecryptedEntries(decrypted);
    };
    run();
  }, [cek, entries, t]);

  const deleteMutation = useMutation({
    mutationFn: (entryId: string) => api.deleteEntry(params.id, entryId),
    onSuccess: () => {
      toast({ title: t("toast.entryDeleted") });
      queryClient.invalidateQueries({ queryKey: ["entries", params.id] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("toast.deleteEntryFailed"), variant: "destructive" });
    },
  });

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const exitSelectMode = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
  }, []);

  const handleBulkDelete = async () => {
    if (!confirm(t("bulk.confirmDelete", { count: selectedIds.size }))) return;
    const ids = Array.from(selectedIds);
    try {
      await api.bulkDeleteEntries(params.id, ids);
      exitSelectMode();
      queryClient.invalidateQueries({ queryKey: ["entries", params.id] });
      toast({ title: t("bulk.deleted", { count: ids.length }) });
    } catch {
      toast({ title: t("bulk.deleteFailed"), variant: "destructive" });
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPassword || !vault?.cek_envelope) return;
    setUnlockLoading(true);
    try {
      const session = getCryptoSession();
      if (!session) throw new Error("no session");
      const { mekEnvelope, mekSalt, argon2Params: argon2ParamsStr } = session;
      const argon2Params = JSON.parse(argon2ParamsStr);
      const { kek } = await derivePasswordKeys(unlockPassword, mekSalt, argon2Params);
      const mek = await unwrapMEK(mekEnvelope, kek);
      storeMEK(mek);
      setLocked(false);
      setUnlockPassword("");
      // Trigger CEK derivation now that MEK is available
      const resolvedCek = await unwrapCEK(vault.cek_envelope, mek);
      setCek(resolvedCek);
      if (vault.delivery_message_enc) {
        try {
          const { decrypt } = await import("@/lib/crypto");
          const msg = await decrypt(vault.delivery_message_enc, resolvedCek);
          setDeliveryMessage(msg);
        } catch {
          setDeliveryMessage(null);
        }
      }
    } catch {
      toast({ title: t("locked.wrongPassword"), variant: "destructive" });
    } finally {
      setUnlockLoading(false);
    }
  };

  if (isLoading || !vault) {
    return <VaultDetailSkeleton />;
  }

  if (locked) {
    if (!getCryptoSession()) {
      // No session yet — the effect above will redirect to /login; render nothing in the meantime
      return null;
    }
    return (
      <div className="mx-auto max-w-md py-6 sm:py-12">
        <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">{t("locked.title")}</h1>
        <p className="mt-3 text-base text-text-secondary [overflow-wrap:anywhere]">
          {t.rich("locked.description", {
            name: vault.name,
            b: (chunks) => <span className="font-semibold text-text-primary">{chunks}</span>,
          })}
        </p>
        <form onSubmit={handleUnlock} className="mt-8 space-y-5">
          <PasswordInput
            label={tc("password")}
            value={unlockPassword}
            onChange={(e) => setUnlockPassword(e.target.value)}
            autoFocus
            autoComplete="current-password"
          />
          <Button type="submit" size="lg" className="w-full" disabled={unlockLoading || !unlockPassword}>
            {unlockLoading ? t("locked.unlocking") : t("locked.unlock")}
          </Button>
        </form>
        <Button type="button" variant="ghost" className="mt-3 h-11 w-full" onClick={() => router.replace("/login")}>
          {t("locked.otherUser")}
        </Button>
      </div>
    );
  }

  return (
    <>
    <div className="space-y-10">
      <div>
        <Link href="/vaults" className="mb-3 inline-flex items-center gap-1.5 py-1 text-sm font-semibold text-primary hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden /> {tv("title")}
        </Link>
          {editingVault ? (
            <EditVaultForm
              vault={vault}
              onDone={() => {
                setEditingVault(false);
                queryClient.invalidateQueries({ queryKey: ["vault", params.id] });
                queryClient.invalidateQueries({ queryKey: ["vaults"] });
              }}
              onCancel={() => setEditingVault(false)}
            />
          ) : (
            <PageHeader title={vault.name} subtitle={vault.description}>
                {cek && (
                  <Button variant="outline" onClick={() => setShowPreview(true)}>
                    <Eye className="h-4 w-4" aria-hidden /> {t("header.preview")}
                  </Button>
                )}
                <Button
                  variant="outline"
                  loading={exporting}
                  onClick={async () => {
                    setExporting(true);
                    try {
                      const blob = await api.exportVault(params.id);
                      saveBlob(blob, `vault-${vault.name}-${new Date().toISOString().slice(0, 10)}.zip`);
                    } catch {
                      toast({ title: t("header.exportFailed"), variant: "destructive" });
                    } finally {
                      setExporting(false);
                    }
                  }}
                >
                  <Download className="h-4 w-4" aria-hidden /> {t("header.export")}
                </Button>
                <Button variant="outline" onClick={() => setEditingVault(true)}>
                  <Pencil className="h-4 w-4" aria-hidden /> {tc("edit")}
                </Button>
            </PageHeader>
          )}
      </div>

      {/* Delivery message section */}
      {cek && (
        <section>
          <SectionHeading title={t("message.heading")}>
            {deliveryMessage && !editingMessage && (
              <Button variant="outline" onClick={() => setEditingMessage(true)}>
                <Pencil className="h-4 w-4" aria-hidden /> {t("message.edit")}
              </Button>
            )}
          </SectionHeading>

          {editingMessage ? (
            <DeliveryMessageForm
              vaultId={params.id}
              cek={cek}
              currentMessage={deliveryMessage}
              onDone={(msg) => {
                setDeliveryMessage(msg);
                setEditingMessage(false);
                queryClient.invalidateQueries({ queryKey: ["vault", params.id] });
              }}
              onCancel={() => setEditingMessage(false)}
            />
          ) : deliveryMessage ? (
            <div
              className="prose-sm rounded-lg border border-border bg-surface px-5 py-4 text-base text-text-primary [overflow-wrap:anywhere]"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(deliveryMessage) }}
            />
          ) : (
            <button
              type="button"
              className="w-full rounded-lg border border-dashed border-text-muted px-5 py-5 text-left text-base text-text-secondary transition-colors hover:border-primary hover:text-text-primary"
              onClick={() => setEditingMessage(true)}
            >
              {t("message.addPrompt")}
            </button>
          )}
        </section>
      )}

      {/* Entries section */}
      <section>
        <SectionHeading title={t("entries.heading", { count: entries?.length ?? 0 })}>
          {!showAddEntry && (
            <div className="flex items-center gap-2">
              {cek && localEntries.length > 0 && (
                selectMode ? (
                  <Button variant="outline" onClick={exitSelectMode}>{tc("cancel")}</Button>
                ) : (
                  <Button variant="outline" onClick={() => setSelectMode(true)}>
                    <CheckSquare className="h-4 w-4" aria-hidden /> {t("entries.select")}
                  </Button>
                )
              )}
              {!selectMode && localEntries.length > 0 && (
                <Button onClick={() => setShowAddEntry(true)}>
                  <Plus className="h-4 w-4" aria-hidden /> {t("entries.add")}
                </Button>
              )}
            </div>
          )}
        </SectionHeading>

        {showAddEntry && cek && (
          <AddEntryForm
            vaultId={params.id}
            cek={cek}
            onDone={() => {
              setShowAddEntry(false);
              queryClient.invalidateQueries({ queryKey: ["entries", params.id] });
            }}
            onCancel={() => setShowAddEntry(false)}
          />
        )}

        {!cek && (
          <p role="status" className="py-4 text-base text-text-secondary">{t("entries.decrypting")}</p>
        )}

        {cek && entries?.length === 0 && !showAddEntry && (
          <EmptyState action={<Button onClick={() => setShowAddEntry(true)}>{t("entries.addFirst")}</Button>}>
            {t("entries.empty")}
          </EmptyState>
        )}

        {cek && localEntries.length > 0 && (() => {
          const grouped = VAULT_ENTRY_GROUPS
            .map((g) => ({ ...g, items: localEntries.filter((e) => e.entry_type === g.type) }))
            .filter((g) => g.items.length > 0);
          const knownTypes = new Set(VAULT_ENTRY_GROUPS.map((g) => g.type));
          const ungrouped = localEntries.filter((e) => !knownTypes.has(e.entry_type));
          if (ungrouped.length > 0) grouped.push({ type: "_other", labelKey: "groups.custom", items: ungrouped });

          return (
            <div className="divide-y divide-border rounded-lg border border-border bg-surface [&>:first-child>button]:rounded-t-lg [&>:last-child>button:only-child]:rounded-b-lg">
              {grouped.map((group) => {
                const isCollapsed = collapsedVaultGroups.has(group.type);
                const sorted = [...group.items].sort((a, b) => {
                  if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1;
                  return a.sort_order - b.sort_order;
                });
                return (
                  <div key={group.type}>
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-muted sm:px-5"
                      onClick={() => toggleVaultGroup(group.type)}
                    >
                      <EntryTypeIcon type={group.type} />
                      <span className="text-base font-semibold text-text-primary">{t(group.labelKey)}</span>
                      <span className="text-base tabular-nums text-text-muted">{group.items.length}</span>
                      <ChevronDown className={cn("ml-auto h-5 w-5 flex-shrink-0 text-text-muted transition-transform", !isCollapsed && "rotate-180")} aria-hidden />
                    </button>
                    {!isCollapsed && (
                      <div className="divide-y divide-border border-t border-border">
                        {sorted.map((entry) => (
                          <div
                            key={entry.id}
                            className={cn(
                              "relative transition-colors",
                              selectMode
                                ? selectedIds.has(entry.id)
                                  ? "cursor-pointer bg-primary-50"
                                  : "cursor-pointer hover:bg-surface-muted"
                                : dragOverId === entry.id && "bg-primary-50"
                            )}
                            role={selectMode ? "checkbox" : undefined}
                            aria-checked={selectMode ? selectedIds.has(entry.id) : undefined}
                            aria-label={selectMode ? (decryptedEntries[entry.id] as { title?: string } | undefined)?.title ?? entry.entry_type : undefined}
                            tabIndex={selectMode ? 0 : undefined}
                            onKeyDown={selectMode ? (e) => {
                              if (e.key !== " " && e.key !== "Enter") return;
                              e.preventDefault();
                              toggleSelect(entry.id);
                            } : undefined}
                            onClick={selectMode ? () => toggleSelect(entry.id) : undefined}
                            draggable={!selectMode}
                            onDragStart={!selectMode ? () => { dragItemId.current = entry.id; } : undefined}
                            onDragOver={!selectMode ? (e) => { e.preventDefault(); setDragOverId(entry.id); } : undefined}
                            onDragLeave={!selectMode ? () => setDragOverId(null) : undefined}
                            onDrop={!selectMode ? () => handleDrop(group.type, entry.id) : undefined}
                            onDragEnd={!selectMode ? () => { dragItemId.current = null; setDragOverId(null); } : undefined}
                          >
                            {selectMode && (
                              <div className="absolute inset-y-0 left-0 flex w-14 items-center justify-center sm:w-[4.25rem]">
                                {selectedIds.has(entry.id)
                                  ? <CheckSquare className="h-5 w-5 text-primary" aria-hidden />
                                  : <Square className="h-5 w-5 text-text-muted" aria-hidden />}
                              </div>
                            )}
                            <div className={cn(selectMode && "pointer-events-none [&_[data-grip]]:invisible")} inert={selectMode}>
                              <EntryCard
                                entry={entry}
                                decrypted={decryptedEntries[entry.id]}
                                expanded={selectMode ? false : expandedEntry === entry.id}
                                onToggle={() =>
                                  setExpandedEntry((prev) => (prev === entry.id ? null : entry.id))
                                }
                                onDelete={() => {
                                  if (confirm(t("entry.confirmDelete"))) {
                                    deleteMutation.mutate(entry.id);
                                  }
                                }}
                                onUpdate={() => queryClient.invalidateQueries({ queryKey: ["entries", params.id] })}
                                onFavoriteToggle={(newVal) =>
                                  setLocalEntries((prev) =>
                                    prev.map((e) => e.id === entry.id ? { ...e, is_favorite: newVal } : e)
                                  )
                                }
                                vaultId={params.id}
                                cek={cek}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </section>

      <section>
        <SectionHeading title={t("access.heading", { count: vaultBeneficiaries?.length ?? 0 })}>
          {cek && !showAssignBeneficiary && (
            <Button variant="outline" onClick={() => setShowAssignBeneficiary(true)}>
              <UserPlus className="h-4 w-4" aria-hidden /> {t("access.grant")}
            </Button>
          )}
        </SectionHeading>

        {/* Access mode toggle — only shown when there are beneficiaries */}
        {vaultBeneficiaries && vaultBeneficiaries.length > 0 && vault && (
          <AccessModeControl vault={vault} onUpdated={() => queryClient.invalidateQueries({ queryKey: ["vault", params.id] })} />
        )}

        {showAssignBeneficiary && cek && (
          <AssignBeneficiaryForm
            vaultId={params.id}
              vaultName={vault?.name ?? ""}
            cek={cek}
            onDone={() => {
              setShowAssignBeneficiary(false);
              queryClient.invalidateQueries({ queryKey: ["vault-beneficiaries", params.id] });
            }}
            onCancel={() => setShowAssignBeneficiary(false)}
          />
        )}

        {vaultBeneficiaries && vaultBeneficiaries.length === 0 && !showAssignBeneficiary && (
          <p className="text-base text-text-secondary">{t("access.none")}</p>
        )}

        {vaultBeneficiaries && vaultBeneficiaries.length > 0 && (
          <ul className={listClass}>
            {vaultBeneficiaries.map((vb) => (
              <VaultBeneficiaryRow
                key={vb.beneficiary_id}
                vaultBeneficiary={vb}
                vaultId={params.id}
                vaultName={vault?.name ?? ""}
                cek={cek}
                isCascading={vault?.access_mode === "cascading"}
                onRemoved={() => queryClient.invalidateQueries({ queryKey: ["vault-beneficiaries", params.id] })}
                onChanged={() => queryClient.invalidateQueries({ queryKey: ["vault-beneficiaries", params.id] })}
              />
            ))}
          </ul>
        )}

        <p className="mt-4 max-w-prose text-sm text-text-muted">{t("access.keyNote")}</p>
      </section>
    </div>

    {showPreview && vault && cek && (
      <VaultPreviewModal
        vault={vault}
        entries={entries ?? []}
        decryptedEntries={decryptedEntries}
        deliveryMessage={deliveryMessage}
        cek={cek}
        onClose={() => setShowPreview(false)}
      />
    )}

    {/* Floating bulk action bar */}
    {selectMode && selectedIds.size > 0 && cek && (
      <div
        role="toolbar"
        aria-label={t("bulk.selected", { count: selectedIds.size })}
        className="fixed inset-x-4 bottom-24 z-50 mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-1 rounded-lg border border-border bg-surface px-2 py-2 shadow-dialog sm:px-3 md:bottom-6 md:left-64"
      >
        <span className="px-2 text-sm font-semibold text-text-primary" role="status">
          {t("bulk.selected", { count: selectedIds.size })}
        </span>
        <Button variant="ghost" className="px-2.5 text-destructive hover:bg-destructive-50 hover:text-destructive-700 sm:px-3" onClick={handleBulkDelete}>
          <Trash2 className="h-4 w-4 max-sm:hidden" aria-hidden /> {tc("delete")}
        </Button>
        <Button variant="ghost" className="px-2.5 sm:px-3" onClick={() => setBulkAction("move")}>
          <ArrowRightLeft className="h-4 w-4 max-sm:hidden" aria-hidden /> {t("bulk.move")}
        </Button>
        <Button variant="ghost" className="px-2.5 sm:px-3" onClick={() => setBulkAction("copy")}>
          <Copy className="h-4 w-4 max-sm:hidden" aria-hidden /> {t("bulk.copy")}
        </Button>
        <Button size="icon" variant="ghost" aria-label={tc("cancel")} onClick={exitSelectMode}>
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    )}

    {bulkAction && cek && (
      <VaultPickerDialog
        action={bulkAction}
        currentVaultId={params.id}
        sourceCek={cek}
        selectedEntries={localEntries.filter((e) => selectedIds.has(e.id))}
        decryptedEntries={decryptedEntries}
        onDone={() => {
          setBulkAction(null);
          exitSelectMode();
          queryClient.invalidateQueries({ queryKey: ["entries", params.id] });
        }}
        onCancel={() => setBulkAction(null)}
      />
    )}
    </>
  );
}

// ---- Vault picker dialog (for move / copy) ----
function VaultPickerDialog({
  action,
  currentVaultId,
  sourceCek,
  selectedEntries,
  decryptedEntries,
  onDone,
  onCancel,
}: {
  action: "move" | "copy";
  currentVaultId: string;
  sourceCek: Uint8Array;
  selectedEntries: VaultEntry[];
  decryptedEntries: Record<string, object>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("vault");
  const tc = useTranslations("common");
  const queryClient = useQueryClient();
  const { data: vaults } = useQuery({ queryKey: ["vaults"], queryFn: () => api.listVaults() });
  const [targetId, setTargetId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const otherVaults = (vaults ?? []).filter((v) => v.id !== currentVaultId);

  const run = async () => {
    if (!targetId) return;
    const targetVault = otherVaults.find((v) => v.id === targetId);
    if (!targetVault?.cek_envelope) return;
    const unreadable = (id: string) => !decryptedEntries[id] || "_error" in decryptedEntries[id];
    if (selectedEntries.some((e) => unreadable(e.id))) {
      toast({ title: t(`picker.${action}.decryptFailed`), variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      const mek = getMEK();
      if (!mek) throw new Error("Session expired");
      const targetCek = await unwrapCEK(targetVault.cek_envelope, mek);

      for (const entry of selectedEntries) {
        const data = { ...decryptedEntries[entry.id] } as Record<string, string>;
        const attachments = await copyAttachments(
          parseAttachments(data), sourceCek, targetCek, (id) => api.copyFile(id, targetId)
        );
        if (attachments.length > 0) data.attachments = JSON.stringify(attachments);

        await api.createEntry(targetId, {
          entry_type: entry.entry_type,
          title: data.title ?? entry.entry_type,
          encrypted_data: await encryptObject(data, targetCek),
          file_ids: attachments.map((a) => a.id),
        });
      }

      if (action === "move") {
        await api.bulkDeleteEntries(currentVaultId, selectedEntries.map((e) => e.id));
      }

      queryClient.invalidateQueries({ queryKey: ["entries", targetId] });
      toast({ title: t(`picker.${action}.done`, { count: selectedEntries.length, name: targetVault.name }) });
      onDone();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t(`picker.${action}.failed`), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-4 sm:items-center" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal
        aria-labelledby="vault-picker-title"
        className="w-full max-w-md space-y-5 rounded-lg border border-border bg-surface p-5 shadow-dialog sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="vault-picker-title" className="text-lg font-bold text-text-primary">
          {t(`picker.${action}.title`, { count: selectedEntries.length })}
        </h2>

        {otherVaults.length === 0 ? (
          <p className="text-base text-text-secondary">{t(`picker.${action}.noVaults`)}</p>
        ) : (
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {otherVaults.map((v) => (
              <button
                key={v.id}
                className={cn(
                  "flex w-full items-center gap-3 rounded-md px-3 py-3 text-left text-base text-text-primary transition-colors",
                  targetId === v.id ? "bg-primary-100 font-semibold" : "hover:bg-surface-muted"
                )}
                type="button"
                aria-pressed={targetId === v.id}
                onClick={() => setTargetId(v.id)}
              >
                <LockKeyhole className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{v.name}</span>
                {targetId === v.id && <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-primary" aria-hidden />}
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <Button variant="outline" className="h-11 flex-1" onClick={onCancel} disabled={loading}>{tc("cancel")}</Button>
          <Button className="h-11 flex-1" disabled={!targetId || loading} loading={loading} onClick={run}>
            {t(`picker.${action}.button`)}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---- Edit vault form ----
function EditVaultForm({
  vault,
  onDone,
  onCancel,
}: {
  vault: Vault;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("vault");
  const tc = useTranslations("common");
  const editVaultSchema = z.object({
    name: z.string().min(1, tc("nameRequired")).max(100, t("edit.nameTooLong")),
    description: z.string().max(500).optional(),
  });
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(editVaultSchema),
    defaultValues: { name: vault.name, description: vault.description ?? "" },
  });

  const mutation = useMutation({
    mutationFn: (data: { name: string; description?: string }) =>
      api.updateVault(vault.id, data),
    onSuccess: () => {
      toast({ title: t("edit.updated"), variant: "success" });
      onDone();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("edit.failed"), variant: "destructive" });
    },
  });

  return (
    <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="max-w-xl space-y-5">
      <Input label={tc("name")} error={errors.name?.message} {...register("name")} />
      <Input label={t("edit.description")} {...register("description")} />
      <div className="flex gap-2">
        <Button type="submit" loading={mutation.isPending}>{tc("save")}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>{tc("cancel")}</Button>
      </div>
    </form>
  );
}

// ---- Entry group definitions ----
type GroupKey = `groups.${EntryType}`;

const VAULT_ENTRY_GROUPS: { type: EntryType | "_other"; labelKey: GroupKey }[] = [
  { type: "contact",   labelKey: "groups.contact" },
  { type: "login",     labelKey: "groups.login" },
  { type: "financial", labelKey: "groups.financial" },
  { type: "card",      labelKey: "groups.card" },
  { type: "identity",  labelKey: "groups.identity" },
  { type: "crypto",    labelKey: "groups.crypto" },
  { type: "file",      labelKey: "groups.file" },
  { type: "note",      labelKey: "groups.note" },
  { type: "custom",    labelKey: "groups.custom" },
];

// ---- Add entry form ----
const ENTRY_TYPES: EntryType[] = [
  "contact", "login", "financial", "card", "identity", "crypto", "file", "note", "custom",
];

function AddEntryForm({
  vaultId,
  cek,
  onDone,
  onCancel,
}: {
  vaultId: string;
  cek: Uint8Array;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("vault");
  const [type, setType] = useState<EntryType>("contact");

  return (
    <Card className="mb-4">
      <CardContent>
        <h3 className="mb-4 text-lg font-bold text-text-primary">{t("addEntry.title")}</h3>

        {/* Type selector */}
        <TooltipProvider>
          <div className="mb-6 flex flex-wrap gap-2">
            {ENTRY_TYPES.map((option) => (
              <Tooltip key={option} content={t(`addEntry.types.${option}.tooltip`)}>
                <button
                  type="button"
                  aria-pressed={type === option}
                  onClick={() => setType(option)}
                  className={cn(
                    "flex min-h-10 items-center gap-2 rounded-full border py-1.5 pl-2.5 pr-4 text-sm font-semibold transition-colors",
                    type === option
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-text-secondary hover:border-primary hover:text-text-primary"
                  )}
                >
                  <EntryTypeIcon type={option} size="sm" selected={type === option} />
                  {t(`addEntry.types.${option}.label`)}
                </button>
              </Tooltip>
            ))}
          </div>
        </TooltipProvider>

        <EntryForm
          vaultId={vaultId}
          cek={cek}
          type={type}
          titlePlaceholder={t(`addEntry.types.${type}.titlePlaceholder`)}
          onDone={onDone}
          onCancel={onCancel}
        />
      </CardContent>
    </Card>
  );
}

function EntryCard({
  entry,
  decrypted,
  expanded,
  onToggle,
  onDelete,
  onUpdate,
  onFavoriteToggle,
  vaultId,
  cek,
}: {
  entry: VaultEntry;
  decrypted?: object;
  expanded: boolean;
  onToggle: () => void;
  onDelete: () => void;
  onUpdate: () => void;
  onFavoriteToggle: (newVal: boolean) => void;
  vaultId: string;
  cek: Uint8Array;
}) {
  const t = useTranslations("vault");
  const tc = useTranslations("common");
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const d = decrypted as Record<string, string> | undefined;
  const title = d?.title ?? entry.entry_type;
  const typeKey = `entryType.${entry.entry_type}` as const;
  const typeName = t.has(typeKey) ? t(typeKey) : entry.entry_type;

  const favMutation = useMutation({
    mutationFn: (val: boolean) => api.updateEntry(vaultId, entry.id, { is_favorite: val }),
    onMutate: (val) => onFavoriteToggle(val),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["entries", vaultId] }),
  });

  if (editing && d) {
    return (
      <div className="px-4 py-5 sm:px-5">
          <h3 className="mb-4 text-lg font-bold text-text-primary">{t("entry.edit")}</h3>
          <EntryForm
            vaultId={vaultId}
            cek={cek}
            type={entry.entry_type as EntryType}
            entry={{ id: entry.id, data: d }}
            onDone={() => { setEditing(false); onUpdate(); }}
            onCancel={() => setEditing(false)}
          />
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center pr-2 transition-colors hover:bg-surface-muted sm:pr-3">
        <GripVertical data-grip className="ml-6 h-5 w-5 flex-shrink-0 cursor-grab text-text-muted active:cursor-grabbing max-sm:hidden" aria-hidden />
        <button type="button" aria-expanded={expanded} className="flex min-w-0 flex-1 items-center gap-3 py-3.5 pl-14 text-left sm:pl-4" onClick={onToggle}>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-medium text-text-primary [overflow-wrap:anywhere]">{d?.title ?? typeName}</span>
          </span>
          <ChevronDown className={cn("h-5 w-5 flex-shrink-0 text-text-muted transition-transform", expanded && "rotate-180")} aria-hidden />
        </button>
        <div className="ml-1 flex flex-shrink-0 items-center">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => favMutation.mutate(!entry.is_favorite)}
            title={entry.is_favorite ? t("entry.unfavorite") : t("entry.favorite")}
            aria-label={entry.is_favorite ? t("entry.unfavorite") : t("entry.favorite")}
          >
            <Star className={cn("h-4 w-4", entry.is_favorite ? "fill-accent text-accent-500" : "text-text-muted")} aria-hidden />
          </Button>
          <div className="relative">
            <Button
              size="icon"
              variant="ghost"
              aria-expanded={menuOpen}
              aria-label={t("entry.menu", { title })}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </Button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }} />
                <div className="absolute right-0 top-10 z-20 w-44 rounded-lg border border-border bg-surface py-1 shadow-dialog">
                  <button
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-text-primary hover:bg-surface-muted disabled:opacity-50"
                    disabled={!d || !!d._error}
                    onClick={(e) => { e.stopPropagation(); setEditing(true); setMenuOpen(false); }}
                  >
                    <Pencil className="h-4 w-4" aria-hidden /> {tc("edit")}
                  </button>
                  <button
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-text-primary hover:bg-surface-muted"
                    onClick={(e) => { e.stopPropagation(); setShowHistory(true); setMenuOpen(false); }}
                  >
                    <History className="h-4 w-4" aria-hidden /> {t("entry.history")}
                  </button>
                  <button
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-destructive hover:bg-destructive-50"
                    onClick={(e) => { e.stopPropagation(); onDelete(); setMenuOpen(false); }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden /> {tc("delete")}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {expanded && d && (
        <div className="space-y-2 border-t border-border bg-surface-muted/50 px-4 py-4 sm:pl-[3.75rem] sm:pr-5">
          <EntryContent type={entry.entry_type} data={d} cek={cek} readPart={api.readFilePart} />
        </div>
      )}

      {showHistory && (
        <HistoryDrawer
          vaultId={vaultId}
          entry={entry}
          attachments={d?.attachments}
          cek={cek}
          onClose={() => setShowHistory(false)}
          onRestored={() => { setShowHistory(false); onUpdate(); }}
        />
      )}
    </div>
  );
}

// ---- Version history drawer ----

function HistoryDrawer({
  vaultId,
  entry,
  attachments,
  cek,
  onClose,
  onRestored,
}: {
  vaultId: string;
  entry: VaultEntry;
  attachments: string | undefined;
  cek: Uint8Array;
  onClose: () => void;
  onRestored: () => void;
}) {
  const t = useTranslations("vault");
  const tc = useTranslations("common");
  const { formatDateTime } = useFormat();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [decryptedVersions, setDecryptedVersions] = useState<Record<string, Record<string, string>>>({});

  const { data: versions = [], isLoading } = useQuery<VaultEntryVersion[]>({
    queryKey: ["entry-history", entry.id],
    queryFn: () => api.getEntryHistory(vaultId, entry.id),
  });

  const decrypt = async (v: VaultEntryVersion) => {
    if (decryptedVersions[v.id]) {
      setExpanded((prev) => (prev === v.id ? null : v.id));
      return;
    }
    try {
      const data = await decryptObject<Record<string, string>>(v.encrypted_data, cek);
      setDecryptedVersions((prev) => ({ ...prev, [v.id]: data }));
      setExpanded(v.id);
    } catch {
      toast({ title: t("history.decryptFailed"), variant: "destructive" });
    }
  };

  const restoreMutation = useMutation({
    mutationFn: async (v: VaultEntryVersion) => {
      const data = decryptedVersions[v.id];
      if (!data) throw new Error("Decrypt the version first");
      // The history has only text. The entry keeps the files that it has now.
      const restored = { ...data };
      delete restored.attachments;
      if (attachments) restored.attachments = attachments;
      await api.updateEntry(vaultId, entry.id, {
        encrypted_data: await encryptObject(restored, cek),
        title: data.title,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["entries", vaultId] });
      toast({ title: t("history.restored"), variant: "success" });
      onRestored();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("history.restoreFailed"), variant: "destructive" });
    },
  });

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div role="dialog" aria-modal aria-labelledby="history-title" className="relative z-10 flex h-full w-full max-w-md flex-col bg-surface shadow-dialog">
        <div className="flex items-center justify-between border-b border-border py-3 pl-5 pr-3">
          <h2 id="history-title" className="text-lg font-bold text-text-primary">{t("history.title")}</h2>
          <Button size="icon" variant="ghost" aria-label={tc("close")} onClick={onClose}>
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading && (
            <div className="p-4 space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-lg bg-surface-muted animate-pulse" />
              ))}
            </div>
          )}

          {!isLoading && versions.length === 0 && (
            <div className="space-y-1 px-5 py-6">
              <p className="text-base font-semibold text-text-primary">{t("history.empty")}</p>
              <p className="text-base text-text-secondary">{t("history.emptyHelp")}</p>
            </div>
          )}

          {!isLoading && versions.length > 0 && (
            <div className="divide-y divide-border">
              {versions.map((v, i) => {
                const isOpen = expanded === v.id;
                const d = decryptedVersions[v.id];
                return (
                  <div key={v.id}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between px-5 py-4 text-left hover:bg-surface-muted"
                      onClick={() => decrypt(v)}
                    >
                      <div>
                        <p className="text-base font-semibold text-text-primary">
                          {i === 0 ? t("history.beforeLast") : t("history.version", { number: versions.length - i })}
                        </p>
                        <p className="text-sm text-text-muted">
                          {t("history.replacedOn", { date: formatDateTime(v.created_at) })}
                        </p>
                      </div>
                      <ChevronDown className={cn("h-5 w-5 flex-shrink-0 text-text-muted transition-transform", isOpen && "rotate-180")} aria-hidden />
                    </button>

                    {isOpen && d && (
                      <div className="space-y-2 bg-surface-muted/50 px-5 py-4">
                        <EntryFields type={entry.entry_type} data={d} />
                        <Button
                          variant="outline"
                          className="mt-2"
                          loading={restoreMutation.isPending}
                          onClick={() => restoreMutation.mutate(v)}
                        >
                          <RotateCcw className="h-4 w-4" aria-hidden /> {t("history.restore")}
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ---- Delivery message form ----
function DeliveryMessageForm({
  vaultId,
  cek,
  currentMessage,
  onDone,
  onCancel,
}: {
  vaultId: string;
  cek: Uint8Array;
  currentMessage: string | null;
  onDone: (msg: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("vault");
  const tc = useTranslations("common");
  const [message, setMessage] = useState(currentMessage ?? "");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      const { encrypt } = await import("@/lib/crypto");
      const delivery_message_enc = message.trim()
        ? await encrypt(message.trim(), cek)
        : "";
      await api.updateVault(vaultId, { delivery_message_enc: delivery_message_enc || null } as Parameters<typeof api.updateVault>[1]);
      toast({ title: t("message.saved"), variant: "success" });
      onDone(message.trim());
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("message.saveFailed"), variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-medium text-text-primary">{t("message.label")}</p>
            <RichTextEditor
              content={message}
              onChange={setMessage}
            />
          </div>
          <p className="text-sm text-text-muted">{t("message.encrypted")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onCancel}>{tc("cancel")}</Button>
            <Button type="submit" loading={isLoading}>{t("message.save")}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

// ---- Access mode control ----
function AccessModeControl({ vault, onUpdated }: { vault: Vault; onUpdated: () => void }) {
  const t = useTranslations("vault");
  const tc = useTranslations("common");
  const isCascading = vault.access_mode === "cascading";
  const [cascadeDays, setCascadeDays] = useState(String(vault.cascade_window_days ?? 30));
  const [saving, setSaving] = useState(false);
  const [savingNotify, setSavingNotify] = useState(false);

  async function handleModeToggle(cascading: boolean) {
    setSaving(true);
    try {
      await api.updateVault(vault.id, { access_mode: cascading ? "cascading" : "simultaneous" });
      toast({ title: cascading ? t("mode.cascadingEnabled") : t("mode.simultaneousEnabled"), variant: "success" });
      onUpdated();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("mode.updateFailed"), variant: "destructive" });
    } finally { setSaving(false); }
  }

  async function handleSaveDays() {
    const days = parseInt(cascadeDays, 10);
    if (isNaN(days) || days < 1) return;
    setSaving(true);
    try {
      await api.updateVault(vault.id, { cascade_window_days: days });
      toast({ title: t("mode.windowUpdated"), variant: "success" });
      onUpdated();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("mode.updateFailed"), variant: "destructive" });
    } finally { setSaving(false); }
  }

  async function handleToggleNotify(checked: boolean) {
    setSavingNotify(true);
    try {
      await api.updateVault(vault.id, { notify_locked_tiers: checked });
      toast({ title: checked ? t("mode.notifyOn") : t("mode.notifyOff"), variant: "success" });
      onUpdated();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("mode.updateFailed"), variant: "destructive" });
    } finally { setSavingNotify(false); }
  }

  return (
    <div className="mb-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-prose text-sm">
          <p className="font-semibold text-text-primary">{t("mode.title")}</p>
          <p className="text-text-secondary">
            {isCascading ? t("mode.cascadingHelp") : t("mode.simultaneousHelp")}
          </p>
        </div>
        <div role="group" aria-label={t("mode.title")} className="flex gap-1 rounded-lg border border-border bg-surface-muted p-1">
          {([
            { value: false, label: "mode.simultaneous" },
            { value: true, label: "mode.cascading" },
          ] as const).map(({ value, label }) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={isCascading === value}
              disabled={saving}
              onClick={() => handleModeToggle(value)}
              className={cn(
                "min-h-10 rounded-md px-4 text-sm transition-colors disabled:opacity-50",
                isCascading === value
                  ? "bg-surface font-bold text-text-primary"
                  : "font-medium text-text-secondary hover:text-text-primary"
              )}
            >
              {t(label)}
            </button>
          ))}
        </div>
      </div>
      {isCascading && (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <label htmlFor="cascade-days" className="min-w-0 flex-1 basis-64 text-sm text-text-primary">{t("mode.window")}</label>
            <div className="flex items-center gap-2 text-sm text-text-secondary">
              <Input
                id="cascade-days"
                type="number"
                min={1}
                max={365}
                value={cascadeDays}
                onChange={(e) => setCascadeDays(e.target.value)}
                className="w-20 text-center"
              />
              {t("mode.days")}
              <Button variant="outline" className="h-11" loading={saving}
                disabled={parseInt(cascadeDays, 10) === vault.cascade_window_days}
                onClick={handleSaveDays}>
                {tc("save")}
              </Button>
            </div>
          </div>
          <div className="flex items-start gap-4">
            <button
              type="button"
              role="switch"
              aria-checked={vault.notify_locked_tiers}
              aria-label={t("mode.notifyTitle")}
              disabled={savingNotify}
              onClick={() => handleToggleNotify(!vault.notify_locked_tiers)}
              className={cn(
                "h-6 w-11 flex-shrink-0 rounded-full border p-0.5 transition-colors disabled:opacity-50",
                vault.notify_locked_tiers ? "border-primary bg-primary" : "border-text-muted bg-surface-muted"
              )}
            >
              <span className={cn(
                "block h-[1.125rem] w-[1.125rem] rounded-full transition-transform",
                vault.notify_locked_tiers ? "translate-x-5 bg-primary-foreground" : "bg-text-muted"
              )} />
            </button>
            <div className="max-w-prose text-sm">
              <p className="font-semibold text-text-primary">{t("mode.notifyTitle")}</p>
              <p className="text-text-secondary">{t("mode.notifyHelp")}</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ---- Assign beneficiary form ----
function AssignBeneficiaryForm({
  vaultId,
  vaultName,
  cek,
  onDone,
  onCancel,
}: {
  vaultId: string;
  vaultName: string;
  cek: Uint8Array;
  onDone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("vault");
  const { data: beneficiaries } = useQuery({
    queryKey: ["beneficiaries"],
    queryFn: () => api.listBeneficiaries(),
  });

  const { data: assigned } = useQuery({
    queryKey: ["vault-beneficiaries", vaultId],
    queryFn: () => api.getVaultBeneficiaries(vaultId),
  });

  const assignedIds = new Set(assigned?.map((a) => a.beneficiary_id) ?? []);
  const available = beneficiaries?.filter((b) => !assignedIds.has(b.id)) ?? [];

  const [selectedId, setSelectedId] = useState("");
  const selected = available.find((b) => b.id === selectedId);

  const handleGrant = async (accessKey: string, hint: string) => {
    const envelope = await wrapCEKForBeneficiary(cek, accessKey);
    await api.assignBeneficiaryToVault(vaultId, {
      beneficiary_id: selectedId,
      beneficiary_cek_envelope: envelope,
      hint,
    });
    toast({ title: t("assign.granted"), variant: "success" });
    onDone();
  };

  return (
    <Card className="mb-4">
      <CardContent>
        <h3 className="text-lg font-bold text-text-primary">{t("assign.title")}</h3>
        <p className="mt-1 max-w-prose text-sm text-text-secondary">{t("assign.description")}</p>
        <div className="mt-5 space-y-5">
          <Select
            label={t("assign.beneficiary")}
            hint={available.length === 0 && beneficiaries && (beneficiaries.length === 0 ? t("assign.noneYet") : t("assign.allAssigned"))}
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            required
          >
            <option value="">{t("assign.select")}</option>
            {available.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.email})
              </option>
            ))}
          </Select>
          <AccessKeyForm
            submitLabel={t("access.grant")}
            about={[selected?.name ?? "", selected?.email ?? "", vaultName]}
            disabled={!selectedId}
            onSubmit={handleGrant}
            onCancel={onCancel}
          />
        </div>
      </CardContent>
    </Card>
  );
}

// ---- Vault beneficiary row ----
type VaultBeneficiaryInfo = {
  id: string;
  vault_id: string;
  beneficiary_id: string;
  hint: string;
  additional_delay_days: number;
  created_at: string;
  beneficiary_name: string;
  beneficiary_email: string;
  needs_confirmation: boolean;
  email_confirmed: boolean;
  beneficiary_photo_data: string | null;
  tier: "primary" | "secondary" | "tertiary" | null;
  tier_unlocked_at: string | null;
};

function VaultBeneficiaryRow({
  vaultBeneficiary: vb,
  vaultId,
  vaultName,
  cek,
  isCascading,
  onRemoved,
  onChanged,
}: {
  vaultBeneficiary: VaultBeneficiaryInfo;
  vaultId: string;
  vaultName: string;
  cek: Uint8Array | null;
  isCascading: boolean;
  onRemoved: () => void;
  onChanged: () => void;
}) {
  const t = useTranslations("vault");
  const tc = useTranslations("common");
  const [rekey, setRekey] = useState(false);
  const [hintDraft, setHintDraft] = useState<string | null>(null);
  const [tierLoading, setTierLoading] = useState(false);

  const removeMutation = useMutation({
    mutationFn: () => api.removeVaultBeneficiary(vaultId, vb.beneficiary_id),
    onSuccess: () => {
      toast({ title: t("row.revoked") });
      onRemoved();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("row.revokeFailed"), variant: "destructive" });
    },
  });

  const hintMutation = useMutation({
    mutationFn: (hint: string) => api.updateBeneficiaryHint(vaultId, vb.beneficiary_id, hint),
    onSuccess: () => {
      toast({ title: t("row.hintUpdated"), variant: "success" });
      setHintDraft(null);
      onChanged();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("row.hintFailed"), variant: "destructive" });
    },
  });

  const handleTierChange = async (tier: "primary" | "secondary" | "tertiary" | null) => {
    setTierLoading(true);
    try {
      await api.setBeneficiaryTier(vaultId, vb.beneficiary_id, { tier });
      toast({ title: tier ? t(`tier.setTo.${tier}`) : t("tier.cleared"), variant: "success" });
      onChanged();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("tier.failed"), variant: "destructive" });
    } finally {
      setTierLoading(false);
    }
  };

  return (
    <li className="space-y-3 px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
          <Avatar name={vb.beneficiary_name} photo={vb.beneficiary_photo_data} className="h-11 w-11" />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold text-text-primary">
              <span className="[overflow-wrap:anywhere]">{vb.beneficiary_name}</span>
              {vb.needs_confirmation && (
                <Badge tone={vb.email_confirmed ? "success" : "warning"}>
                  {vb.email_confirmed ? t("row.confirmed") : t("row.notConfirmed")}
                </Badge>
              )}
            </p>
            <p className="text-sm text-text-muted [overflow-wrap:anywhere]">{vb.beneficiary_email}</p>
          </div>
        </div>
        <div className="ml-auto flex flex-shrink-0 items-center gap-1">
          <Button variant="ghost" className="px-3" aria-expanded={rekey} onClick={() => { setRekey((v) => !v); setHintDraft(null); }}>
            <Key className="h-4 w-4" aria-hidden /> {t("row.changeKey")}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="hover:bg-destructive-50 hover:text-destructive"
            title={t("row.revoke")}
            aria-label={`${t("row.revoke")}: ${vb.beneficiary_name}`}
            disabled={removeMutation.isPending}
            onClick={() => {
              if (confirm(t("row.confirmRevoke", { name: vb.beneficiary_name }))) {
                removeMutation.mutate();
              }
            }}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
      {!rekey && (
        <div>
          {hintDraft === null ? (
            <p className="text-sm text-text-secondary [overflow-wrap:anywhere]">
              {vb.hint ? t("row.hint", { hint: vb.hint }) : t("row.noHint")}{" "}
              <button type="button" className="whitespace-nowrap py-1 font-semibold text-primary hover:underline" onClick={() => setHintDraft(vb.hint)}>
                {vb.hint ? t("row.editHint") : t("row.addHint")}
              </button>
            </p>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => { e.preventDefault(); hintMutation.mutate(hintDraft); }}
            >
              <Input
                id={`hint-${vb.id}`}
                label={t("row.hintLabel")}
                maxLength={MAX_HINT_LENGTH}
                value={hintDraft}
                onChange={(e) => setHintDraft(e.target.value)}
                hint={t("row.hintHelp")}
                autoFocus
              />
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setHintDraft(null)}>{tc("cancel")}</Button>
                <Button type="submit" loading={hintMutation.isPending}>{t("row.saveHint")}</Button>
              </div>
            </form>
          )}
        </div>
      )}
      {rekey && cek && (
        <div className="border-t border-border pt-4">
          <p className="mb-4 text-sm text-text-secondary">{t("row.oldKey")}</p>
          <AccessKeyForm
            submitLabel={t("row.updateKey")}
            initialHint={vb.hint}
            about={[vb.beneficiary_name, vb.beneficiary_email, vaultName]}
            onCancel={() => setRekey(false)}
            onSubmit={async (accessKey, hint) => {
              const envelope = await wrapCEKForBeneficiary(cek, accessKey);
              await api.assignBeneficiaryToVault(vaultId, {
                beneficiary_id: vb.beneficiary_id,
                beneficiary_cek_envelope: envelope,
                hint,
              });
              toast({ title: t("row.keyUpdated"), variant: "success" });
              setRekey(false);
              onChanged();
            }}
          />
        </div>
      )}
      {isCascading && (
        <div role="group" aria-label={t("tier.label")} className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-text-secondary">{t("tier.label")}</span>
          {(["primary", "secondary", "tertiary"] as const).map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={vb.tier === level}
              disabled={tierLoading}
              onClick={() => handleTierChange(vb.tier === level ? null : level)}
              className={cn(
                "min-h-9 rounded-full border px-4 text-sm font-semibold transition-colors disabled:opacity-50",
                vb.tier === level
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-text-secondary hover:border-primary hover:text-text-primary"
              )}
            >
              {t(`tier.${level}`)}
            </button>
          ))}
          {vb.tier && (
            <Button size="sm" variant="ghost" disabled={tierLoading} onClick={() => handleTierChange(null)}>
              {t("tier.clear")}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

// ---- Vault preview modal ----
function VaultPreviewModal({
  vault,
  entries,
  decryptedEntries,
  deliveryMessage,
  cek,
  onClose,
}: {
  vault: Vault;
  entries: VaultEntry[];
  decryptedEntries: Record<string, object>;
  deliveryMessage: string | null;
  cek: Uint8Array;
  onClose: () => void;
}) {
  const t = useTranslations("vault");
  const tp = useTranslations("portal");
  const { appName } = useAppName();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const [printing, setPrinting] = useState(false);

  const handlePrint = () => {
    document.body.classList.add("printing-modal");
    flushSync(() => setPrinting(true));
    window.print();
    document.body.classList.remove("printing-modal");
    setPrinting(false);
  };

  const modal = (
    <div data-print-modal className="fixed inset-0 z-[9999] flex flex-col overflow-y-auto bg-background">
      <PublicHeader className="sticky top-0 z-10 print:static">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground print:hidden">
          <Eye className="h-3.5 w-3.5" aria-hidden /> {t("preview.ownerPreview")}
        </span>
        <Button
          size="icon"
          variant="ghost"
          onClick={onClose}
          aria-label={t("preview.close")}
          className="text-white hover:bg-white/10 hover:text-white print:hidden"
        >
          <X className="h-5 w-5" aria-hidden />
        </Button>
      </PublicHeader>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:py-14">
        <DeliveredVault
          name={vault.name}
          description={vault.description}
          message={deliveryMessage}
          entries={entries}
          decryptedEntries={decryptedEntries}
          cek={cek}
          readPart={api.readFilePart}
          printing={printing}
        >
          <section className="rounded-lg bg-surface-muted px-5 py-5 print:hidden sm:px-8 sm:py-6">
            <h2 className="text-lg font-bold text-text-primary">{t("preview.howItLooks")}</h2>
            <p className="mt-1 max-w-[65ch] text-base text-text-secondary">{t("preview.howItLooksHelp")}</p>
            <Button variant="outline" className="mt-4 h-11 w-full sm:w-auto" onClick={handlePrint}>
              {t("preview.print")}
            </Button>
          </section>
        </DeliveredVault>
      </main>

      <footer className="px-4 pb-8 text-center text-xs text-text-muted">
        {tp("delivery.footer", { appName })}
      </footer>
    </div>
  );

  if (!mounted) return null;
  return createPortal(modal, document.body);
}

function VaultDetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="h-9 w-9 rounded skeleton" />
        <div className="h-7 w-48 rounded skeleton" />
      </div>
      <div className="space-y-2">
        {[1, 2, 3].map((i) => <div key={i} className="h-14 rounded-lg skeleton" />)}
      </div>
    </div>
  );
}
