"use client";

import { DEFAULT_APP_NAME } from "@/lib/brand";
import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal, flushSync } from "react-dom";
import DOMPurify from "dompurify";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  Pencil,
  Trash2,
  Key,
  FileText,
  Globe,
  CreditCard,
  Landmark,
  StickyNote,
  MoreHorizontal,
  Save,
  X,
  ChevronDown,
  ChevronUp,
  UserPlus,
  Mail,
  CheckCircle2,
  MailCheck,
  Eye,
  Shield,
  ShieldEllipsis,
  Unlock,
  Heart,
  Phone,
  BadgeCheck,
  Star,
  GripVertical,
  History,
  RotateCcw,
  Download,
  Square,
  CheckSquare,
  Copy,
  ArrowRightLeft,
} from "lucide-react";
import { api, APIError } from "@/lib/api";
import { EntryContent, EntryFields } from "@/components/entry-content";
import { EntryForm } from "@/components/entry-form";
import { copyAttachments, parseAttachments, saveBlob } from "@/lib/files";
import { AccessKeyForm, MAX_HINT_LENGTH } from "@/components/access-key-form";
import { Button } from "@/components/ui/button";
import { Input, PasswordInput } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toaster";
import { getMEK, getCryptoSession, storeMEK, derivePasswordKeys, unwrapMEK, unwrapCEK, encryptObject, decryptObject, wrapCEKForBeneficiary } from "@/lib/crypto";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { cn, entryTypeIcon } from "@/lib/utils";
import type { Vault, VaultEntry, EntryType, VaultEntryVersion } from "@/types";

export default function VaultDetailPage() {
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
        toast({ title: "Failed to decrypt vault. Your key may have changed.", variant: "destructive" });
      });
  }, [vault, router]);

  // Decrypt entries as they come in
  useEffect(() => {
    if (!cek || !entries) return;
    const run = async () => {
      const decrypted: Record<string, object> = {};
      for (const entry of entries) {
        try {
          decrypted[entry.id] = await decryptObject(entry.encrypted_data, cek);
        } catch {
          decrypted[entry.id] = { _error: "Could not decrypt" };
        }
      }
      setDecryptedEntries(decrypted);
    };
    run();
  }, [cek, entries]);

  const deleteMutation = useMutation({
    mutationFn: (entryId: string) => api.deleteEntry(params.id, entryId),
    onSuccess: () => {
      toast({ title: "Entry deleted" });
      queryClient.invalidateQueries({ queryKey: ["entries", params.id] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : "Failed to delete entry", variant: "destructive" });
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
    if (!confirm(`Delete ${selectedIds.size} entr${selectedIds.size === 1 ? "y" : "ies"}? This cannot be undone.`)) return;
    const ids = Array.from(selectedIds);
    try {
      await api.bulkDeleteEntries(params.id, ids);
      exitSelectMode();
      queryClient.invalidateQueries({ queryKey: ["entries", params.id] });
      toast({ title: `${ids.length} entr${ids.length === 1 ? "y" : "ies"} deleted` });
    } catch {
      toast({ title: "Failed to delete entries", variant: "destructive" });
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
      toast({ title: "Incorrect password. Please try again.", variant: "destructive" });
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
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="w-full max-w-sm space-y-6 text-center">
          <div className="flex justify-center">
            <div className="h-14 w-14 rounded-full bg-surface border border-border flex items-center justify-center">
              <Shield className="h-7 w-7 text-primary" />
            </div>
          </div>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-text-primary">Vault locked</h2>
            <p className="text-sm text-text-secondary">
              Enter your password to access <span className="font-medium">{vault.name}</span>.
            </p>
          </div>
          <form onSubmit={handleUnlock} className="space-y-3 text-left">
            <PasswordInput
              placeholder="Password"
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              autoFocus
              autoComplete="current-password"
            />
            <Button type="submit" className="w-full" disabled={unlockLoading || !unlockPassword}>
              {unlockLoading ? "Unlocking…" : "Unlock"}
            </Button>
          </form>
          <button
            type="button"
            className="text-sm text-text-muted hover:text-text-secondary transition-colors"
            onClick={() => router.replace("/login")}
          >
            Sign in as a different user
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start gap-3">
        <Button asChild variant="ghost" size="icon" className="mt-0.5 flex-shrink-0">
          <Link href="/vaults">
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="flex-1 min-w-0">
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
            <div className="flex items-start justify-between gap-2">
              <div>
                <h1 className="text-2xl font-semibold text-text-primary">{vault.name}</h1>
                {vault.description && (
                  <p className="text-sm text-text-secondary mt-1">{vault.description}</p>
                )}
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                {cek && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1.5"
                    onClick={() => setShowPreview(true)}
                  >
                    <Eye className="h-3.5 w-3.5" /> Preview
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1.5"
                  loading={exporting}
                  onClick={async () => {
                    setExporting(true);
                    try {
                      const blob = await api.exportVault(params.id);
                      saveBlob(blob, `vault-${vault.name}-${new Date().toISOString().slice(0, 10)}.zip`);
                    } catch {
                      toast({ title: "Export failed", variant: "destructive" });
                    } finally {
                      setExporting(false);
                    }
                  }}
                >
                  <Download className="h-3.5 w-3.5" /> Export
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1.5"
                  onClick={() => setEditingVault(true)}
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Delivery message section */}
      {cek && (
        <div>
          <h2 className="text-sm font-medium text-text-secondary uppercase tracking-wide mb-3">
            Message to beneficiaries
          </h2>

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
            <div className="relative rounded-lg border border-border bg-surface-muted/50 px-4 py-3 pr-10 group">
              <div className="text-sm text-text-primary prose-sm" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(deliveryMessage) }} />
              <button
                className="absolute top-2.5 right-2.5 p-1 rounded text-text-muted hover:text-text-primary hover:bg-border transition-colors opacity-0 group-hover:opacity-100"
                onClick={() => setEditingMessage(true)}
                title="Edit message"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              className="w-full text-left rounded-lg border border-dashed border-border px-4 py-4 hover:border-primary/50 hover:bg-surface-muted/50 transition-colors group"
              onClick={() => setEditingMessage(true)}
            >
              <p className="text-sm text-text-muted group-hover:text-text-secondary">
                + Add a personal note your beneficiaries will see when they open this vault.
              </p>
            </button>
          )}
        </div>
      )}

      {/* Entries section */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-medium text-text-secondary uppercase tracking-wide">
            Contents ({entries?.length ?? 0})
          </h2>
          {!showAddEntry && (
            <div className="flex items-center gap-2">
              {cek && localEntries.length > 0 && (
                selectMode ? (
                  <Button size="sm" variant="ghost" onClick={exitSelectMode}>
                    Cancel
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => setSelectMode(true)}>
                    <CheckSquare className="h-3.5 w-3.5" /> Select
                  </Button>
                )
              )}
              {!selectMode && (
                <Button size="sm" className="gap-1.5" onClick={() => setShowAddEntry(true)}>
                  <Plus className="h-3.5 w-3.5" /> Add entry
                </Button>
              )}
            </div>
          )}
        </div>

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
          <div className="text-sm text-text-muted text-center py-6">
            Decrypting vault contents…
          </div>
        )}

        {cek && entries?.length === 0 && !showAddEntry && (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-10 gap-3">
              <FileText className="h-8 w-8 text-text-muted" />
              <p className="text-sm text-text-secondary text-center">
                This vault is empty. Add entries to store information for your beneficiaries.
              </p>
              <Button size="sm" className="gap-1.5" onClick={() => setShowAddEntry(true)}>
                <Plus className="h-3.5 w-3.5" /> Add first entry
              </Button>
            </CardContent>
          </Card>
        )}

        {cek && localEntries.length > 0 && (() => {
          const grouped = VAULT_ENTRY_GROUPS
            .map((g) => ({ ...g, items: localEntries.filter((e) => e.entry_type === g.type) }))
            .filter((g) => g.items.length > 0);
          const knownTypes = new Set(VAULT_ENTRY_GROUPS.map((g) => g.type));
          const ungrouped = localEntries.filter((e) => !knownTypes.has(e.entry_type));
          if (ungrouped.length > 0) grouped.push({ type: "_other", label: "Other", items: ungrouped });

          return (
            <div className="space-y-2">
              {grouped.map((group) => {
                const isCollapsed = collapsedVaultGroups.has(group.type);
                const sorted = [...group.items].sort((a, b) => {
                  if (a.is_favorite !== b.is_favorite) return a.is_favorite ? -1 : 1;
                  return a.sort_order - b.sort_order;
                });
                return (
                  <div key={group.type} className="rounded-lg border border-border bg-surface overflow-visible">
                    <button
                      className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-surface-muted/50 transition-colors"
                      onClick={() => toggleVaultGroup(group.type)}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-text-muted">
                          {entryTypeIcon(group.type as EntryType)}
                        </span>
                        <span className="text-sm font-semibold text-text-primary">{group.label}</span>
                        <span className="text-xs text-text-muted bg-surface-muted px-2 py-0.5 rounded-full font-medium">
                          {group.items.length}
                        </span>
                      </div>
                      {isCollapsed
                        ? <ChevronDown className="h-4 w-4 text-text-muted flex-shrink-0" />
                        : <ChevronUp className="h-4 w-4 text-text-muted flex-shrink-0" />}
                    </button>
                    {!isCollapsed && (
                      <div className="border-t border-border space-y-0">
                        {sorted.map((entry) => (
                          <div
                            key={entry.id}
                            className={cn(
                              "border-b border-border last:border-b-0 transition-colors flex items-stretch",
                              selectMode
                                ? selectedIds.has(entry.id)
                                  ? "bg-primary/5 cursor-pointer"
                                  : "cursor-pointer hover:bg-surface-muted/40"
                                : dragOverId === entry.id && "bg-primary/5 border-t-2 border-t-primary/40"
                            )}
                            onClick={selectMode ? () => toggleSelect(entry.id) : undefined}
                            draggable={!selectMode}
                            onDragStart={!selectMode ? () => { dragItemId.current = entry.id; } : undefined}
                            onDragOver={!selectMode ? (e) => { e.preventDefault(); setDragOverId(entry.id); } : undefined}
                            onDragLeave={!selectMode ? () => setDragOverId(null) : undefined}
                            onDrop={!selectMode ? () => handleDrop(group.type, entry.id) : undefined}
                            onDragEnd={!selectMode ? () => { dragItemId.current = null; setDragOverId(null); } : undefined}
                          >
                            {selectMode && (
                              <div className="flex items-center justify-center w-10 flex-shrink-0">
                                {selectedIds.has(entry.id)
                                  ? <CheckSquare className="h-4 w-4 text-primary" />
                                  : <Square className="h-4 w-4 text-text-muted" />}
                              </div>
                            )}
                            <div className={cn(selectMode ? "flex-1 min-w-0 pointer-events-none" : "w-full")}>
                              <EntryCard
                                entry={entry}
                                decrypted={decryptedEntries[entry.id]}
                                expanded={selectMode ? false : expandedEntry === entry.id}
                                onToggle={() =>
                                  setExpandedEntry((prev) => (prev === entry.id ? null : entry.id))
                                }
                                onDelete={() => {
                                  if (confirm("Delete this entry? This cannot be undone.")) {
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
      </div>

      {/* Access section */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-medium text-text-secondary uppercase tracking-wide">
            Access ({vaultBeneficiaries?.length ?? 0})
          </h2>
          {cek && !showAssignBeneficiary && (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setShowAssignBeneficiary(true)}>
              <UserPlus className="h-3.5 w-3.5" /> Grant access
            </Button>
          )}
        </div>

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
          <p className="text-sm text-text-muted py-3">
            No beneficiaries have access to this vault yet.
          </p>
        )}

        {vaultBeneficiaries && vaultBeneficiaries.length > 0 && (
          <div className="space-y-2">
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
          </div>
        )}

        <p className="text-xs text-text-muted mt-3">
          Each beneficiary needs a unique access key that you share with them privately. This key is never sent to our servers.
        </p>
      </div>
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
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 bg-surface border border-border rounded-full shadow-lg shadow-black/10 whitespace-nowrap">
        <span className="text-sm font-medium text-text-primary pr-1">
          {selectedIds.size} selected
        </span>
        <div className="h-4 w-px bg-border" />
        <button
          className="flex items-center gap-1.5 text-sm px-2.5 py-1.5 rounded-full text-destructive hover:bg-destructive/10 transition-colors"
          onClick={handleBulkDelete}
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </button>
        <button
          className="flex items-center gap-1.5 text-sm px-2.5 py-1.5 rounded-full hover:bg-surface-muted/60 transition-colors"
          onClick={() => setBulkAction("move")}
        >
          <ArrowRightLeft className="h-3.5 w-3.5" /> Move
        </button>
        <button
          className="flex items-center gap-1.5 text-sm px-2.5 py-1.5 rounded-full hover:bg-surface-muted/60 transition-colors"
          onClick={() => setBulkAction("copy")}
        >
          <Copy className="h-3.5 w-3.5" /> Copy
        </button>
        <div className="h-4 w-px bg-border" />
        <button className="text-text-muted hover:text-text-secondary transition-colors" onClick={exitSelectMode}>
          <X className="h-4 w-4" />
        </button>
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
      toast({ title: `Could not decrypt all entries, so nothing was ${action === "move" ? "moved" : "copied"}`, variant: "destructive" });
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
      const label = action === "move" ? "moved" : "copied";
      toast({ title: `${selectedEntries.length} entr${selectedEntries.length === 1 ? "y" : "ies"} ${label} to ${targetVault.name}` });
      onDone();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : `Failed to ${action} entries`, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div className="bg-surface rounded-xl border border-border shadow-xl w-full max-w-sm p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">
            {action === "move" ? "Move" : "Copy"} {selectedEntries.length} entr{selectedEntries.length === 1 ? "y" : "ies"} to…
          </h3>
          <button className="text-text-muted hover:text-text-secondary" onClick={onCancel}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {otherVaults.length === 0 ? (
          <p className="text-sm text-text-secondary py-2">You have no other vaults to {action} to. Create another vault first.</p>
        ) : (
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {otherVaults.map((v) => (
              <button
                key={v.id}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors",
                  targetId === v.id ? "bg-primary/10 text-primary" : "hover:bg-surface-muted/50"
                )}
                onClick={() => setTargetId(v.id)}
              >
                <span className="text-lg">{v.icon}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{v.name}</p>
                </div>
                {targetId === v.id && <CheckCircle2 className="h-4 w-4 flex-shrink-0" />}
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <Button variant="outline" className="flex-1" onClick={onCancel} disabled={loading}>Cancel</Button>
          <Button className="flex-1" disabled={!targetId || loading} loading={loading} onClick={run}>
            {action === "move" ? "Move" : "Copy"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---- Edit vault form ----
const editVaultSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  description: z.string().max(500).optional(),
});

function EditVaultForm({
  vault,
  onDone,
  onCancel,
}: {
  vault: Vault;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(editVaultSchema),
    defaultValues: { name: vault.name, description: vault.description ?? "" },
  });

  const mutation = useMutation({
    mutationFn: (data: { name: string; description?: string }) =>
      api.updateVault(vault.id, data),
    onSuccess: () => {
      toast({ title: "Vault updated", variant: "success" });
      onDone();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : "Update failed", variant: "destructive" });
    },
  });

  return (
    <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-3">
      <Input label="Name" error={errors.name?.message} {...register("name")} />
      <Input label="Description" {...register("description")} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={mutation.isPending} className="gap-1.5">
          <Save className="h-3.5 w-3.5" /> Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </form>
  );
}

// ---- Entry group definitions ----
const VAULT_ENTRY_GROUPS = [
  { type: "contact",   label: "Contacts" },
  { type: "login",     label: "Logins" },
  { type: "financial", label: "Financial Accounts" },
  { type: "card",      label: "Cards" },
  { type: "identity",  label: "Identity Documents" },
  { type: "crypto",    label: "Crypto" },
  { type: "file",      label: "Documents" },
  { type: "note",      label: "Notes" },
  { type: "custom",    label: "Other" },
];

// ---- Add entry form ----
const ENTRY_TYPES: { value: EntryType; label: string; icon: React.ReactNode; tooltip: string }[] = [
  { value: "contact",  label: "Contact",      icon: "👤", tooltip: "Important people to reach — doctor, lawyer, work manager, etc." },
  { value: "login",    label: "Login",        icon: "🔑", tooltip: "Website & app credentials — email, streaming, online banking, etc." },
  { value: "financial",label: "Financial",    icon: "🏦", tooltip: "Bank accounts, investments, retirement funds, routing numbers, etc." },
  { value: "card",     label: "Card",         icon: "💳", tooltip: "Credit & debit cards — card number, CVV, PIN, expiration, etc." },
  { value: "identity", label: "ID / Passport",icon: "🪪", tooltip: "Passports, driver's licenses, national IDs, and other identity documents." },
  { value: "crypto",   label: "Crypto",       icon: "🪙", tooltip: "Crypto wallets & exchanges — seed phrases, wallet addresses, etc." },
  { value: "file",     label: "Document",     icon: "📎", tooltip: "Physical documents — will, insurance policy, property deed, etc." },
  { value: "note",     label: "Note",         icon: "📝", tooltip: "A personal note — instructions, wishes, or anything in your own words." },
  { value: "custom",   label: "Custom",       icon: "⚙️", tooltip: "Anything that doesn't fit another category — memberships, subscriptions, etc." },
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
  const [type, setType] = useState<EntryType>("contact");

  return (
    <Card className="mb-3">
      <CardContent className="pt-5">
        <h3 className="text-sm font-medium text-text-primary mb-4">New entry</h3>

        {/* Type selector */}
        <TooltipProvider>
          <div className="flex flex-wrap gap-2 mb-4">
            {ENTRY_TYPES.map((t) => (
              <Tooltip key={t.value} content={t.tooltip}>
                <button
                  type="button"
                  onClick={() => setType(t.value)}
                  className={cn(
                    "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors",
                    type === t.value
                      ? "bg-primary text-white border-primary"
                      : "border-border text-text-secondary hover:border-primary/50 hover:text-text-primary"
                  )}
                >
                  {t.icon} {t.label}
                </button>
              </Tooltip>
            ))}
          </div>
        </TooltipProvider>

        <EntryForm
          vaultId={vaultId}
          cek={cek}
          type={type}
          titlePlaceholder={
            type === "contact" ? "e.g. Dr. Sarah Johnson, John at State Farm" :
            type === "login" ? "e.g. Netflix, Gmail, Amazon" :
            type === "financial" ? "e.g. Chase Checking, Fidelity 401k" :
            type === "card" ? "e.g. Visa ending in 4242" :
            type === "identity" ? "e.g. US Passport, Driver's License" :
            type === "crypto" ? "e.g. Coinbase, Ledger wallet" :
            type === "file" ? "e.g. Life insurance policy" :
            type === "note" ? "e.g. Instructions for my executor" :
            "e.g. Gym membership, Storage unit"
          }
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
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const d = decrypted as Record<string, string> | undefined;
  const icon = entryTypeIcon(entry.entry_type as EntryType);
  const title = d?.title ?? entry.entry_type;

  const favMutation = useMutation({
    mutationFn: (val: boolean) => api.updateEntry(vaultId, entry.id, { is_favorite: val }),
    onMutate: (val) => onFavoriteToggle(val),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["entries", vaultId] }),
  });

  if (editing && d) {
    return (
      <Card className="mb-3">
        <CardContent className="pt-5">
          <h3 className="text-sm font-medium text-text-primary mb-4">Edit entry</h3>
          <EntryForm
            vaultId={vaultId}
            cek={cek}
            type={entry.entry_type as EntryType}
            entry={{ id: entry.id, data: d }}
            onDone={() => { setEditing(false); onUpdate(); }}
            onCancel={() => setEditing(false)}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="bg-surface">
      <div
        className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-surface-muted transition-colors"
        onClick={onToggle}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripVertical
            className="h-4 w-4 text-text-muted/40 hover:text-text-muted flex-shrink-0 cursor-grab active:cursor-grabbing"
            onClick={(e) => e.stopPropagation()}
          />
          <span className="text-text-muted">{icon}</span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary truncate">{title}</p>
            {title.toLowerCase() !== entry.entry_type.toLowerCase() && (
              <p className="text-xs text-text-muted capitalize">{entry.entry_type}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0 ml-2">
          <Button
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            onClick={(e) => { e.stopPropagation(); favMutation.mutate(!entry.is_favorite); }}
            title={entry.is_favorite ? "Remove from favorites" : "Add to favorites"}
          >
            <Star className={cn("h-3.5 w-3.5", entry.is_favorite ? "fill-amber-400 text-amber-400" : "text-text-muted/50")} />
          </Button>
          <div className="relative">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </Button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }} />
                <div className="absolute right-0 top-7 z-20 w-36 rounded-lg border border-border bg-surface shadow-dialog py-1">
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2 text-sm text-text-primary hover:bg-surface-muted disabled:opacity-50"
                    disabled={!d || !!d._error}
                    onClick={(e) => { e.stopPropagation(); setEditing(true); setMenuOpen(false); }}
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2 text-sm text-text-primary hover:bg-surface-muted"
                    onClick={(e) => { e.stopPropagation(); setShowHistory(true); setMenuOpen(false); }}
                  >
                    <History className="h-3.5 w-3.5" /> History
                  </button>
                  <button
                    className="flex w-full items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-destructive-50"
                    onClick={(e) => { e.stopPropagation(); onDelete(); setMenuOpen(false); }}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </>
            )}
          </div>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-text-muted" />
          ) : (
            <ChevronDown className="h-4 w-4 text-text-muted" />
          )}
        </div>
      </div>

      {expanded && d && (
        <div className="border-t border-border px-4 py-3 space-y-2 bg-surface-muted/50 rounded-b-lg">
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
      toast({ title: "Failed to decrypt this version.", variant: "destructive" });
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
      toast({ title: "Entry restored to selected version.", variant: "success" });
      onRestored();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : "Restore failed.", variant: "destructive" });
    },
  });

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/30" onClick={onClose} />
      <div className="relative z-10 w-full max-w-sm bg-surface h-full shadow-xl flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-text-muted" />
            <h2 className="text-sm font-semibold text-text-primary">Version history</h2>
          </div>
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={onClose}>
            <X className="h-4 w-4" />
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
            <div className="flex flex-col items-center justify-center h-48 gap-2 text-center px-6">
              <History className="h-8 w-8 text-text-muted" />
              <p className="text-sm text-text-secondary">No previous versions found.</p>
              <p className="text-xs text-text-muted">Versions are saved each time you edit an entry. They have the text, but not the files.</p>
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
                      className="w-full flex items-center justify-between px-4 py-3 hover:bg-surface-muted text-left"
                      onClick={() => decrypt(v)}
                    >
                      <div>
                        <p className="text-sm font-medium text-text-primary">
                          {i === 0 ? "Before the last change" : `Version ${versions.length - i}`}
                        </p>
                        <p className="text-xs text-text-muted mt-0.5">
                          Replaced on {new Date(v.created_at).toLocaleString()}
                        </p>
                      </div>
                      <ChevronDown className={cn("h-4 w-4 text-text-muted transition-transform", isOpen && "rotate-180")} />
                    </button>

                    {isOpen && d && (
                      <div className="px-4 pb-3 space-y-2 bg-surface-muted/40">
                        <EntryFields type={entry.entry_type} data={d} />
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-2 gap-1.5"
                          loading={restoreMutation.isPending}
                          onClick={() => restoreMutation.mutate(v)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Restore this version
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
      toast({ title: "Message saved", variant: "success" });
      onDone(message.trim());
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : "Failed to save message", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card className="mb-3">
      <CardContent className="pt-5">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-secondary">Personal message</label>
            <RichTextEditor
              content={message}
              onChange={setMessage}
            />
          </div>
          <p className="text-xs text-text-muted">
            This message is encrypted and can only be read by your beneficiaries after they unlock the vault.
          </p>
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
            <Button type="submit" size="sm" loading={isLoading}>Save message</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

// ---- Access mode control ----
function AccessModeControl({ vault, onUpdated }: { vault: Vault; onUpdated: () => void }) {
  const isCascading = vault.access_mode === "cascading";
  const [cascadeDays, setCascadeDays] = useState(String(vault.cascade_window_days ?? 30));
  const [saving, setSaving] = useState(false);
  const [savingNotify, setSavingNotify] = useState(false);

  async function handleModeToggle(cascading: boolean) {
    setSaving(true);
    try {
      await api.updateVault(vault.id, { access_mode: cascading ? "cascading" : "simultaneous" });
      toast({ title: cascading ? "Cascading mode enabled" : "Simultaneous mode enabled", variant: "success" });
      onUpdated();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : "Failed to update", variant: "destructive" });
    } finally { setSaving(false); }
  }

  async function handleSaveDays() {
    const days = parseInt(cascadeDays, 10);
    if (isNaN(days) || days < 1) return;
    setSaving(true);
    try {
      await api.updateVault(vault.id, { cascade_window_days: days });
      toast({ title: "Cascade window updated", variant: "success" });
      onUpdated();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : "Failed to update", variant: "destructive" });
    } finally { setSaving(false); }
  }

  async function handleToggleNotify(checked: boolean) {
    setSavingNotify(true);
    try {
      await api.updateVault(vault.id, { notify_locked_tiers: checked });
      toast({ title: checked ? "Locked-tier notifications on" : "Locked-tier notifications off", variant: "success" });
      onUpdated();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : "Failed to update", variant: "destructive" });
    } finally { setSavingNotify(false); }
  }

  return (
    <div className="rounded-lg border border-border bg-surface-muted/40 px-4 py-3 mb-3 space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-text-primary">Delivery mode</p>
          <p className="text-xs text-text-muted mt-0.5">
            {isCascading
              ? "Cascading — beneficiaries receive access in tiers, one after another."
              : "Simultaneous — all beneficiaries receive access at the same time."}
          </p>
        </div>
        <div className="flex rounded-md border border-border overflow-hidden flex-shrink-0">
          {([
            { value: false, label: "Simultaneous" },
            { value: true, label: "Cascading" },
          ] as const).map(({ value, label }) => (
            <button
              key={label}
              disabled={saving}
              onClick={() => handleModeToggle(value)}
              className={cn(
                "px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50",
                isCascading === value
                  ? "bg-primary text-primary-foreground"
                  : "text-text-muted hover:bg-surface-muted"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {isCascading && (
        <>
          <div className="flex items-center gap-2">
            <p className="text-xs text-text-secondary flex-1">
              Cascade window — days before moving to the next tier if unreached:
            </p>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={365}
                value={cascadeDays}
                onChange={(e) => setCascadeDays(e.target.value)}
                className="w-16 text-sm rounded-md border border-border bg-surface px-2 py-1 text-center text-text-primary outline-none focus:ring-2 focus:ring-primary/30"
              />
              <span className="text-xs text-text-muted">days</span>
              <Button size="sm" variant="outline" loading={saving}
                disabled={parseInt(cascadeDays, 10) === vault.cascade_window_days}
                onClick={handleSaveDays}>
                Save
              </Button>
            </div>
          </div>
          <div className="flex items-start gap-3 pt-0.5">
            <button
              role="switch"
              aria-checked={vault.notify_locked_tiers}
              disabled={savingNotify}
              onClick={() => handleToggleNotify(!vault.notify_locked_tiers)}
              className={cn(
                "mt-0.5 h-4 w-7 flex-shrink-0 rounded-full border transition-colors disabled:opacity-50",
                vault.notify_locked_tiers
                  ? "bg-primary border-primary"
                  : "bg-surface-muted border-border"
              )}
            >
              <span className={cn(
                "block h-3 w-3 rounded-full bg-white shadow transition-transform mx-0.5",
                vault.notify_locked_tiers ? "translate-x-3" : "translate-x-0"
              )} />
            </button>
            <div>
              <p className="text-xs font-medium text-text-primary leading-tight">
                Notify secondary &amp; tertiary on trigger
              </p>
              <p className="text-xs text-text-muted mt-0.5 leading-relaxed">
                Send a heads-up email when the switch fires — no access link, just awareness that their turn is coming.
              </p>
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
    toast({ title: "Access granted", variant: "success" });
    onDone();
  };

  return (
    <Card className="mb-3">
      <CardContent className="pt-5">
        <h3 className="text-sm font-medium text-text-primary mb-1">Grant vault access</h3>
        <p className="text-xs text-text-muted mb-4">
          Choose a beneficiary and set an access key. Share the access key with them directly — it&apos;s never stored on our servers.
        </p>
        <div className="space-y-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-text-secondary">Beneficiary</label>
            <select
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              required
            >
              <option value="">Select a beneficiary...</option>
              {available.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.email})
                </option>
              ))}
            </select>
            {available.length === 0 && beneficiaries && (
              <p className="text-xs text-text-muted mt-1">
                {beneficiaries.length === 0
                  ? "No beneficiaries yet. Add one from the Beneficiaries page."
                  : "All beneficiaries already have access to this vault."}
              </p>
            )}
          </div>
          <AccessKeyForm
            submitLabel="Grant access"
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
  email_confirmed: boolean;
  beneficiary_photo_data: string | null;
  tier: "primary" | "secondary" | "tertiary" | null;
  tier_unlocked_at: string | null;
};

const TIER_LABELS: Record<string, string> = {
  primary: "Primary",
  secondary: "Secondary",
  tertiary: "Tertiary",
};

const TIER_COLORS: Record<string, string> = {
  primary: "bg-amber-500 text-white border-amber-500",
  secondary: "bg-sky-500 text-white border-sky-500",
  tertiary: "bg-violet-500 text-white border-violet-500",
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
  const [rekey, setRekey] = useState(false);
  const [hintDraft, setHintDraft] = useState<string | null>(null);
  const [tierLoading, setTierLoading] = useState(false);

  const removeMutation = useMutation({
    mutationFn: () => api.removeVaultBeneficiary(vaultId, vb.beneficiary_id),
    onSuccess: () => {
      toast({ title: "Access revoked" });
      onRemoved();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : "Failed to revoke", variant: "destructive" });
    },
  });

  const hintMutation = useMutation({
    mutationFn: (hint: string) => api.updateBeneficiaryHint(vaultId, vb.beneficiary_id, hint),
    onSuccess: () => {
      toast({ title: "Hint updated", variant: "success" });
      setHintDraft(null);
      onChanged();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : "Failed to update the hint", variant: "destructive" });
    },
  });

  const handleTierChange = async (tier: "primary" | "secondary" | "tertiary" | null) => {
    setTierLoading(true);
    try {
      await api.setBeneficiaryTier(vaultId, vb.beneficiary_id, { tier });
      toast({ title: tier ? `Set to ${TIER_LABELS[tier]}` : "Tier cleared", variant: "success" });
      onChanged();
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : "Failed to set tier", variant: "destructive" });
    } finally {
      setTierLoading(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-surface overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-full bg-primary-50 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {vb.beneficiary_photo_data ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={vb.beneficiary_photo_data} alt={vb.beneficiary_name} className="h-full w-full object-cover" />
            ) : (
              <span className="text-xs font-semibold text-primary">
                {vb.beneficiary_name.charAt(0).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary">{vb.beneficiary_name}</p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Mail className="h-3 w-3 text-text-muted flex-shrink-0" />
              <span className="text-xs text-text-muted truncate">{vb.beneficiary_email}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 ml-3">
          <span className={cn(
            "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium",
            vb.email_confirmed ? "bg-success-50 text-success-700" : "bg-surface-muted text-text-muted"
          )}>
            {vb.email_confirmed ? <CheckCircle2 className="h-3 w-3" /> : <MailCheck className="h-3 w-3" />}
            {vb.email_confirmed ? "Confirmed" : "Invited"}
          </span>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-text-muted hover:text-text-primary"
            title="Change access key"
            onClick={() => { setRekey((v) => !v); setHintDraft(null); }}
          >
            <Key className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-8 w-8 text-text-muted hover:text-destructive hover:bg-destructive-50"
            title="Revoke access"
            loading={removeMutation.isPending}
            onClick={() => {
              if (confirm(`Revoke ${vb.beneficiary_name}'s access to this vault?`)) {
                removeMutation.mutate();
              }
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      {!rekey && (
        <div className="border-t border-border px-4 py-2.5 bg-surface-muted/30">
          {hintDraft === null ? (
            <div className="flex items-center gap-2">
              <p className="text-xs text-text-muted truncate">{vb.hint ? `Hint: ${vb.hint}` : "No hint"}</p>
              <button className="text-xs text-primary hover:underline flex-shrink-0" onClick={() => setHintDraft(vb.hint)}>
                {vb.hint ? "Edit hint" : "Add hint"}
              </button>
            </div>
          ) : (
            <form
              className="space-y-2"
              onSubmit={(e) => { e.preventDefault(); hintMutation.mutate(hintDraft); }}
            >
              <Input
                id={`hint-${vb.id}`}
                label="Hint"
                maxLength={MAX_HINT_LENGTH}
                value={hintDraft}
                onChange={(e) => setHintDraft(e.target.value)}
                hint="It is not encrypted, so do not write the key here. The access key does not change."
                autoFocus
              />
              <div className="flex gap-2 justify-end">
                <Button type="button" size="sm" variant="ghost" onClick={() => setHintDraft(null)}>Cancel</Button>
                <Button type="submit" size="sm" loading={hintMutation.isPending}>Save hint</Button>
              </div>
            </form>
          )}
        </div>
      )}
      {rekey && cek && (
        <div className="border-t border-border px-4 py-3 bg-surface-muted/50">
          <p className="text-xs text-text-muted mb-3">The old key stops working when you save the new one.</p>
          <AccessKeyForm
            submitLabel="Update key"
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
              toast({ title: "Access key updated", variant: "success" });
              setRekey(false);
              onChanged();
            }}
          />
        </div>
      )}
      {isCascading && (
        <div className="border-t border-border px-4 py-2.5 bg-surface-muted/30 flex items-center gap-2 flex-wrap">
          <span className="text-xs text-text-muted">Cascade tier:</span>
          {(["primary", "secondary", "tertiary"] as const).map((t) => (
            <button
              key={t}
              disabled={tierLoading}
              onClick={() => handleTierChange(vb.tier === t ? null : t)}
              className={cn(
                "px-2.5 py-0.5 rounded-full text-xs font-medium border transition-colors disabled:opacity-50",
                vb.tier === t
                  ? TIER_COLORS[t]
                  : "border-border text-text-muted hover:bg-surface-muted"
              )}
            >
              {TIER_LABELS[t]}
            </button>
          ))}
          {vb.tier && (
            <button
              disabled={tierLoading}
              onClick={() => handleTierChange(null)}
              className="text-xs text-text-muted hover:text-text-primary ml-1 transition-colors disabled:opacity-50"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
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
  const { data: branding } = useQuery({ queryKey: ["branding"], queryFn: () => api.getBranding(), staleTime: Infinity });
  const appName = branding?.app_name || DEFAULT_APP_NAME;
  const [expandedEntry, setExpandedEntry] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const PREVIEW_GROUPS = [
    { type: "contact",   label: "Contacts" },
    { type: "login",     label: "Logins" },
    { type: "financial", label: "Financial Accounts" },
    { type: "card",      label: "Cards" },
    { type: "identity",  label: "Identity Documents" },
    { type: "crypto",    label: "Crypto" },
    { type: "file",      label: "Documents" },
    { type: "note",      label: "Notes" },
    { type: "custom",    label: "Other" },
  ];

  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set(PREVIEW_GROUPS.map((g) => g.type))
  );
  const [printing, setPrinting] = useState(false);

  const handlePrint = () => {
    document.body.classList.add("printing-modal");
    flushSync(() => setPrinting(true));
    window.print();
    document.body.classList.remove("printing-modal");
    setPrinting(false);
  };

  const grouped = PREVIEW_GROUPS
    .map((g) => ({ ...g, items: entries.filter((e) => e.entry_type === g.type) }))
    .filter((g) => g.items.length > 0);

  const knownTypes = new Set(PREVIEW_GROUPS.map((g) => g.type));
  const ungrouped = entries.filter((e) => !knownTypes.has(e.entry_type));
  if (ungrouped.length > 0) grouped.push({ type: "_other", label: "Other", items: ungrouped });

  const toggleGroup = (type: string) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      next.has(type) ? next.delete(type) : next.add(type);
      return next;
    });

  const modal = (
    <div data-print-modal className="fixed inset-0 z-[9999] flex flex-col overflow-y-auto gradient-portal">
      {/* Matches portal header exactly */}
      <header className="flex items-center gap-2.5 px-6 py-4 bg-transparent sticky top-0 z-10">
        {branding?.app_name ? (
          <ShieldEllipsis className="h-5 w-5 text-primary" aria-hidden />
        ) : (
          <img src="/logo.svg" alt={appName} className="h-7 w-7 rounded-md" />
        )}
        <span className="text-base font-semibold text-text-primary">{appName}</span>
        <span className="text-text-muted mx-1">·</span>
        <span className="text-sm text-text-muted">Secure delivery</span>
        <div className="ml-auto flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 text-xs font-medium border border-amber-200">
            <Eye className="h-3 w-3" /> Owner preview
          </span>
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Matches portal main layout exactly */}
      <main className="flex-1 flex flex-col items-center p-4">
        <div className="w-full max-w-2xl space-y-5 py-8">
          {/* Vault header — matches VaultView in portal */}
          <div className="text-center pt-2">
            <div className="h-16 w-16 rounded-full bg-rose-50 flex items-center justify-center mx-auto mb-4" style={{ boxShadow: "0 0 0 6px #fff1f2" }}>
              <Heart className="h-7 w-7 text-rose-400" />
            </div>
            <h1 className="text-2xl font-semibold text-text-primary">{vault.name}</h1>
            {vault.description && (
              <p className="text-sm text-text-secondary mt-2 max-w-sm mx-auto">{vault.description}</p>
            )}
          </div>

          {/* Delivery message — matches portal style */}
          {deliveryMessage && (
            <div className="rounded-xl border border-amber-200/80 dark:border-amber-700/60 bg-amber-50/60 dark:bg-amber-950/30 px-5 py-5">
              <p className="text-xs font-semibold text-amber-700/80 dark:text-amber-400/80 mb-3 uppercase tracking-wider">A message left for you</p>
              <div className="text-sm text-text-primary leading-relaxed prose-sm" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(deliveryMessage) }} />
            </div>
          )}

          {/* Entries — grouped, matches portal exactly */}
          {entries.length === 0 ? (
            <div className="rounded-xl bg-surface/80 py-10 text-center text-sm text-text-muted" style={{ boxShadow: "0 1px 6px rgba(0,0,0,0.05)" }}>
              This vault doesn&apos;t contain any entries yet.
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-text-muted font-medium px-1 mb-1">
                {entries.length} item{entries.length === 1 ? "" : "s"} · {grouped.length} group{grouped.length === 1 ? "" : "s"}
              </p>
              {grouped.map((group) => {
                const isCollapsed = collapsedGroups.has(group.type);
                return (
                  <div key={group.type} className="rounded-xl overflow-hidden" style={{ boxShadow: "0 1px 6px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)" }}>
                    <button
                      className="w-full flex items-center justify-between px-4 py-3 bg-surface hover:bg-surface-muted/50 transition-colors"
                      onClick={() => toggleGroup(group.type)}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-text-muted text-base">
                          {entryTypeIcon(group.type as EntryType)}
                        </span>
                        <span className="text-sm font-semibold text-text-primary">{group.label}</span>
                        <span className="text-xs text-text-muted bg-surface-muted px-2 py-0.5 rounded-full font-medium">
                          {group.items.length}
                        </span>
                      </div>
                      {isCollapsed
                        ? <ChevronDown className="h-4 w-4 text-text-muted flex-shrink-0" />
                        : <ChevronUp className="h-4 w-4 text-text-muted flex-shrink-0" />}
                    </button>
                    {(printing || !isCollapsed) && (
                      <div className="border-t border-border/40">
                        {group.items.map((entry, idx) => {
                          const d = decryptedEntries[entry.id] as Record<string, string> | undefined;
                          const title = d?.title ?? entry.entry_type;
                          const expanded = expandedEntry === entry.id;
                          const isLast = idx === group.items.length - 1;
                          return (
                            <div key={entry.id} className={cn("bg-surface", !isLast && "border-b border-border/30")}>
                              <div
                                className="flex items-center justify-between px-4 py-3 cursor-pointer hover:bg-surface-muted/40 transition-colors"
                                onClick={() => setExpandedEntry((p) => (p === entry.id ? null : entry.id))}
                              >
                                <p className="text-sm font-medium text-text-primary truncate">{title}</p>
                                {!printing && (expanded
                                  ? <ChevronUp className="h-4 w-4 text-text-muted flex-shrink-0 ml-2" />
                                  : <ChevronDown className="h-4 w-4 text-text-muted flex-shrink-0 ml-2" />)}
                              </div>
                              {(printing || expanded) && d && (
                                <div className="border-t border-border/40 px-4 py-4 space-y-4 bg-surface-muted">
                                  <EntryContent type={entry.entry_type} data={d} cek={cek} readPart={api.readFilePart} />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Save options — matches portal style */}
          <div className="rounded-xl border border-border bg-surface-muted px-5 py-4 space-y-3 print:hidden">
            <p className="text-sm font-medium text-text-primary">This is how it will look to your beneficiary</p>
            <p className="text-xs text-text-secondary leading-relaxed">
              They will see a Save as JSON and Print button to keep a copy before the link expires. You can print this preview or close it to continue editing.
            </p>
            <button
              onClick={handlePrint}
              className="w-full rounded-lg border border-border bg-surface hover:bg-surface-muted text-text-primary text-sm font-medium py-2.5 transition-colors"
            >
              Print this preview
            </button>
          </div>
        </div>
      </main>

      <footer className="py-4 text-center text-xs text-text-muted border-t border-border">
        {appName} · Your information is end-to-end encrypted and decrypted only in your browser.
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
