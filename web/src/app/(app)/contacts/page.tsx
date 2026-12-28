"use client";

import { useState, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, useRouter } from "next/navigation";
import Cropper from "react-easy-crop";
import type { Point, Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import { Camera, Check, ChevronDown, Key, LockKeyhole, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { api, APIError } from "@/lib/api";
import { getMEK, unwrapCEK, wrapCEKForBeneficiary } from "@/lib/crypto";
import { AccessKeyForm } from "@/components/access-key-form";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { EmptyState, listClass, PageHeader } from "@/components/ui/page";
import { isLimitReached, PlanLimitNotice, usePlan } from "@/components/plan";
import { toast } from "@/components/ui/toaster";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { LanguageSelect } from "@/components/language-switcher";
import type { Language } from "@/i18n/config";
import { cn } from "@/lib/utils";
import type { Beneficiary, BeneficiaryVaultItem, Vault, TrustedContact } from "@/types";

// ─── Tab navigation ────────────────────────────────────────────────────────

type Tab = "beneficiaries" | "trusted-contacts";

function TabBar({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  const t = useTranslations("contacts");
  const tabs: { id: Tab; label: string }[] = [
    { id: "beneficiaries", label: t("tabs.beneficiaries") },
    { id: "trusted-contacts", label: t("tabs.trusted") },
  ];
  return (
    <div className="flex gap-1 rounded-lg border border-border bg-surface-muted p-1">
      {tabs.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={active === id}
          onClick={() => onChange(id)}
          className={cn(
            "min-h-10 rounded-md px-4 text-sm transition-colors",
            active === id
              ? "bg-surface font-bold text-text-primary"
              : "font-medium text-text-secondary hover:text-text-primary"
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ─── Photo crop dialog ─────────────────────────────────────────────────────

async function getCroppedImg(imageSrc: string, pixelCrop: Area): Promise<string> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = imageSrc;
  });
  const canvas = document.createElement("canvas");
  const size = 256;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, pixelCrop.x, pixelCrop.y, pixelCrop.width, pixelCrop.height, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.8);
}

function PhotoCropDialog({ imageSrc, onCancel, onCrop }: {
  imageSrc: string;
  onCancel: () => void;
  onCrop: (dataUrl: string) => void;
}) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const onCropComplete = useCallback((_: Area, pixels: Area) => setCroppedAreaPixels(pixels), []);

  async function handleConfirm() {
    if (!croppedAreaPixels) return;
    onCrop(await getCroppedImg(imageSrc, croppedAreaPixels));
  }

  return (
    <div role="dialog" aria-modal aria-label={t("photo.choose")} className="fixed inset-0 z-[80] flex flex-col bg-black">
      <div className="relative flex-1">
        <Cropper image={imageSrc} crop={crop} zoom={zoom} aspect={1} cropShape="round"
          showGrid={false} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onCropComplete} />
      </div>
      <div className="flex flex-col gap-4 bg-black px-6 py-5 text-white">
        <label className="flex items-center gap-4 text-sm">
          {t("photo.zoom")}
          <input type="range" min={1} max={3} step={0.01} value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-white" />
        </label>
        <div className="flex gap-3">
          <Button type="button" variant="ghost" className="h-11 flex-1 text-white hover:bg-white/15 hover:text-white" onClick={onCancel}>
            {tc("cancel")}
          </Button>
          <Button type="button" className="h-11 flex-1 bg-white text-black hover:bg-white/90" onClick={handleConfirm}>
            {t("photo.use")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function PhotoField({ name, photo, onChange }: { name: string; photo: string | null; onChange: (photo: string) => void }) {
  const t = useTranslations("contacts");
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function openFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) setCropSrc(URL.createObjectURL(file));
    e.target.value = "";
  }

  function closeCrop() {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  }

  return (
    <>
      {cropSrc && (
        <PhotoCropDialog imageSrc={cropSrc} onCancel={closeCrop} onCrop={(dataUrl) => { closeCrop(); onChange(dataUrl); }} />
      )}
      <button type="button" className="group flex items-center gap-4 rounded-md text-sm font-semibold text-primary" onClick={() => inputRef.current?.click()}>
        <Avatar name={name} photo={photo} className="h-16 w-16 text-xl" />
        <span className="inline-flex items-center gap-2 group-hover:underline">
          <Camera className="h-4 w-4" aria-hidden /> {t("photo.choose")}
        </span>
      </button>
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={openFile} />
    </>
  );
}

function Explainer({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 text-sm text-text-secondary">
      <h2 className="text-base font-bold text-text-primary">{title}</h2>
      {children}
    </section>
  );
}

const strong = (c: React.ReactNode) => <span className="font-semibold text-text-primary">{c}</span>;

function CheckboxCard({ checked, onChange, label, description }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors",
        checked ? "border-primary bg-primary-50" : "border-border bg-surface hover:bg-surface-muted"
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border-2",
          checked ? "border-primary bg-primary text-primary-foreground" : "border-text-muted"
        )}
      >
        {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />}
      </span>
      <span>
        <span className="block font-semibold text-text-primary">{label}</span>
        <span className="block text-text-secondary">{description}</span>
      </span>
    </button>
  );
}

// ─── Beneficiaries tab ─────────────────────────────────────────────────────

const makeAddBeneficiarySchema = (messages: { name: string; email: string }) => z.object({
  name: z.string().min(1, messages.name).max(100),
  email: z.string().email(messages.email),
  relationship: z.string().max(100).optional(),
});
type AddBeneficiaryForm = z.infer<ReturnType<typeof makeAddBeneficiarySchema>>;

function BeneficiariesTab({ tabs }: { tabs: React.ReactNode }) {
  const t = useTranslations("contacts");
  const [showAdd, setShowAdd] = useState(false);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["beneficiaries"],
    queryFn: () => api.listBeneficiaries() as Promise<Beneficiary[]>,
  });
  const beneficiaries = data ?? [];
  const limitReached = isLimitReached(usePlan()?.limits.max_beneficiaries, beneficiaries.length);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {tabs}
        {!showAdd && beneficiaries.length > 0 && (
          <Button disabled={limitReached} onClick={() => setShowAdd(true)}>
            <Plus className="h-4 w-4" aria-hidden /> {t("beneficiaries.add")}
          </Button>
        )}
      </div>

      {limitReached && <PlanLimitNotice limit="beneficiaries" />}

      {showAdd && !limitReached && (
        <AddBeneficiaryForm
          onClose={() => setShowAdd(false)}
          onAdded={() => {
            setShowAdd(false);
            queryClient.invalidateQueries({ queryKey: ["beneficiaries"] });
          }}
        />
      )}

      {isLoading ? (
        <ListSkeleton />
      ) : beneficiaries.length > 0 ? (
        <ul className={listClass}>
          {beneficiaries.map((b) => <BeneficiaryRow key={b.id} beneficiary={b} />)}
        </ul>
      ) : !showAdd && (
        <EmptyState
          title={t("beneficiaries.emptyTitle")}
          action={<Button onClick={() => setShowAdd(true)}>{t("beneficiaries.addFirst")}</Button>}
        >
          {t("beneficiaries.emptyBody")}
        </EmptyState>
      )}

      {beneficiaries.length > 0 && <Notice>{t.rich("beneficiaries.nextStep", { b: strong })}</Notice>}

      <Explainer title={t("beneficiaries.whatIs")}>
        <p>{t.rich("beneficiaries.explainer", { b: strong })}</p>
        <p>{t("beneficiaries.alsoTrusted")}</p>
      </Explainer>
    </div>
  );
}

function AddBeneficiaryForm({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [language, setLanguage] = useState<Language>(locale);
  const [needsConfirmation, setNeedsConfirmation] = useState(true);
  const [photoData, setPhotoData] = useState<string | null>(null);

  const { register, handleSubmit, formState: { errors }, watch } = useForm<AddBeneficiaryForm>({
    resolver: zodResolver(makeAddBeneficiarySchema({ name: tc("nameRequired"), email: tc("invalidEmail") })),
  });
  const nameValue = watch("name") ?? "";
  const emailValue = (watch("email") ?? "").trim().toLowerCase();

  const trustedContacts = (queryClient.getQueryData<TrustedContact[]>(["trusted-contacts"]) ?? []);
  const alreadyTrustedContact = emailValue.length > 4 && trustedContacts.some(
    (contact) => contact.email.toLowerCase() === emailValue
  );

  const mutation = useMutation({
    mutationFn: (data: AddBeneficiaryForm) => api.createBeneficiary({
      name: data.name, email: data.email,
      relationship: data.relationship,
      photo_data: photoData ?? undefined,
      language,
      needs_confirmation: needsConfirmation,
    }),
    onSuccess: () => { toast({ title: t("beneficiaries.added"), variant: "success" }); onAdded(); },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("errors.add"), variant: "destructive" });
    },
  });

  return (
    <Card>
      <CardContent>
        <h2 className="text-lg font-bold text-text-primary">{t("beneficiaries.addTitle")}</h2>
        <p className="mt-1 text-sm text-text-secondary">{t("beneficiaries.addSubtitle")}</p>
        <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="mt-5 space-y-5">
          <PhotoField name={nameValue} photo={photoData} onChange={setPhotoData} />
          <div className="grid gap-5 sm:grid-cols-2">
            <Input label={t("form.fullName")} placeholder={t("form.fullNamePlaceholder")} error={errors.name?.message} {...register("name")} />
            <Input label={tc("emailAddress")} type="email" placeholder={t("form.emailPlaceholder")} error={errors.email?.message} {...register("email")} />
          </div>
          <Input label={t("form.relationship")} placeholder={t("form.relationshipPlaceholder")} error={errors.relationship?.message} {...register("relationship")} />
          <LanguageSelect label={tc("emailLanguage")} hint={t("form.emailLanguageHint")} value={language} onChange={setLanguage} />
          <CheckboxCard checked={needsConfirmation} onChange={setNeedsConfirmation}
            label={t("beneficiaries.askConfirm")} description={t("beneficiaries.askConfirmHelp")} />
          {alreadyTrustedContact && <Notice>{t("beneficiaries.alreadyTrusted")}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>{tc("cancel")}</Button>
            <Button type="submit" loading={mutation.isPending}>{t("beneficiaries.add")}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function BeneficiaryRow({ beneficiary: b }: { beneficiary: Beneficiary }) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(b.name);
  const [email, setEmail] = useState(b.email);
  const [relationship, setRelationship] = useState(b.relationship ?? "");
  const [language, setLanguage] = useState<Language>(b.language);
  const [needsConfirmation, setNeedsConfirmation] = useState(b.needs_confirmation);
  const [photoData, setPhotoData] = useState<string | null>(b.photo_data ?? null);

  const [showVaultAccess, setShowVaultAccess] = useState(false);
  const [showGrantForm, setShowGrantForm] = useState(false);
  const [grantVaultId, setGrantVaultId] = useState("");
  const [changeKeyVaultId, setChangeKeyVaultId] = useState<string | null>(null);

  const { data: assignedVaultsData, refetch: refetchVaults } = useQuery({
    queryKey: ["beneficiary-vaults", b.id],
    queryFn: () => api.getBeneficiaryVaults(b.id),
    enabled: showVaultAccess,
  });
  const assignedVaults = assignedVaultsData ?? [];

  const { data: allVaultsData } = useQuery({
    queryKey: ["vaults"],
    queryFn: () => api.listVaults(),
    enabled: showGrantForm || changeKeyVaultId !== null,
  });
  const allVaults = allVaultsData ?? [];
  const assignedVaultIds = new Set(assignedVaults.map((v) => v.id));
  const availableVaults = allVaults.filter((v) => !assignedVaultIds.has(v.id));

  const removeAccessMutation = useMutation({
    mutationFn: (vaultId: string) => api.removeVaultBeneficiary(vaultId, b.id),
    onSuccess: () => { toast({ title: t("access.removed") }); void refetchVaults(); },
    onError: (err) => toast({ title: err instanceof APIError ? err.message : t("errors.remove"), variant: "destructive" }),
  });

  async function saveAccessKey(vaultId: string, accessKey: string, hint: string) {
    const vault = allVaults.find((v) => v.id === vaultId);
    if (!vault) throw new Error(t("errors.vaultNotFound"));
    const mek = getMEK();
    if (!mek) throw new Error(t("errors.sessionExpired"));
    const cek = await unwrapCEK(vault.cek_envelope, mek);
    const envelope = await wrapCEKForBeneficiary(cek, accessKey);
    await api.assignBeneficiaryToVault(vaultId, { beneficiary_id: b.id, beneficiary_cek_envelope: envelope, hint });
    void refetchVaults();
  }

  const deleteMutation = useMutation({
    mutationFn: () => api.deleteBeneficiary(b.id),
    onSuccess: () => { toast({ title: t("beneficiaries.removed") }); queryClient.invalidateQueries({ queryKey: ["beneficiaries"] }); },
    onError: (err) => toast({ title: err instanceof APIError ? err.message : t("errors.remove"), variant: "destructive" }),
  });

  const resendMutation = useMutation({
    mutationFn: () => api.resendBeneficiaryConfirmation(b.id),
    onSuccess: () => toast({ title: t("beneficiaries.invitationResent"), variant: "success" }),
    onError: (err) => toast({ title: err instanceof APIError ? err.message : t("errors.resend"), variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: () => api.updateBeneficiary(b.id, {
      name: name.trim(), email: email.trim(),
      relationship: relationship.trim() || undefined,
      photo_data: photoData ?? undefined,
      language,
      needs_confirmation: needsConfirmation,
    }),
    onSuccess: () => {
      toast({ title: t("beneficiaries.updated"), variant: "success" });
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ["beneficiaries"] });
    },
    onError: (err) => toast({ title: err instanceof APIError ? err.message : t("errors.update"), variant: "destructive" }),
  });

  if (editing) {
    return (
      <li className="space-y-5 px-4 py-5 sm:px-5">
        <PhotoField name={name} photo={photoData} onChange={setPhotoData} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label={t("form.fullName")} value={name} onChange={(e) => setName(e.target.value)} />
          <Input label={tc("emailAddress")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <Input label={t("form.relationship")} value={relationship} onChange={(e) => setRelationship(e.target.value)} placeholder={t("form.relationshipPlaceholderShort")} />
        <LanguageSelect label={tc("emailLanguage")} hint={t("form.emailLanguageHint")} value={language} onChange={setLanguage} />
        <CheckboxCard checked={needsConfirmation} onChange={setNeedsConfirmation}
          label={t("beneficiaries.askConfirm")} description={t("beneficiaries.askConfirmHelp")} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setEditing(false)}>{tc("cancel")}</Button>
          <Button loading={updateMutation.isPending} onClick={() => updateMutation.mutate()}>{tc("saveChanges")}</Button>
        </div>
      </li>
    );
  }

  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4 sm:px-5">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
          <Avatar name={b.name} photo={photoData} className="h-11 w-11" />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-semibold text-text-primary">
              <span className="[overflow-wrap:anywhere]">{b.name}</span>
              {b.needs_confirmation && (
                <Badge tone={b.email_confirmed ? "success" : "warning"}>
                  {b.email_confirmed ? t("beneficiaries.confirmed") : t("beneficiaries.notConfirmed")}
                </Badge>
              )}
            </p>
            <p className="text-sm text-text-muted [overflow-wrap:anywhere]">
              {b.email}{b.relationship && <> · {b.relationship}</>}
            </p>
          </div>
        </div>
        <div className="ml-auto flex flex-shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            className="px-3"
            aria-expanded={showVaultAccess}
            onClick={() => { setShowVaultAccess((v) => !v); if (showVaultAccess) setShowGrantForm(false); }}
          >
            {t("access.title")}
            <ChevronDown className={cn("h-4 w-4 transition-transform", showVaultAccess && "rotate-180")} aria-hidden />
          </Button>
          <Button size="icon" variant="ghost" title={t("beneficiaries.resend")} aria-label={`${t("beneficiaries.resend")}: ${b.name}`}
            disabled={resendMutation.isPending} onClick={() => resendMutation.mutate()}>
            <RefreshCw className={cn("h-4 w-4", resendMutation.isPending && "animate-spin")} aria-hidden />
          </Button>
          <Button size="icon" variant="ghost" title={tc("edit")} aria-label={`${tc("edit")}: ${b.name}`} onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" aria-hidden />
          </Button>
          <Button size="icon" variant="ghost" className="hover:bg-destructive-50 hover:text-destructive"
            title={t("beneficiaries.remove")} aria-label={`${t("beneficiaries.remove")}: ${b.name}`} disabled={deleteMutation.isPending}
            onClick={() => { if (confirm(t("beneficiaries.removeConfirm", { name: b.name }))) deleteMutation.mutate(); }}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>

      {showVaultAccess && (
        <div className="space-y-4 border-t border-border bg-surface-muted/50 px-4 py-4 sm:px-5">
          {assignedVaults.length === 0
            ? <p className="text-sm text-text-secondary">{t("access.none")}</p>
            : (
              <ul className="space-y-3">
                {assignedVaults.map((vault) => (
                  <li key={vault.id}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <LockKeyhole className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden />
                        <span className="min-w-0 text-sm font-medium text-text-primary [overflow-wrap:anywhere]">{vault.name}</span>
                        {vault.tier && (
                          <Badge tone="primary">
                            {vault.tier === "primary" ? t("tier.primary") : vault.tier === "secondary" ? t("tier.secondary") : t("tier.tertiary")}
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-shrink-0 items-center gap-1">
                        <Button size="icon" variant="ghost"
                          title={t("access.changeKey", { vault: vault.name })} aria-label={t("access.changeKey", { vault: vault.name })}
                          onClick={() => setChangeKeyVaultId(changeKeyVaultId === vault.id ? null : vault.id)}>
                          <Key className="h-4 w-4" aria-hidden />
                        </Button>
                        <Button size="icon" variant="ghost" className="hover:bg-destructive-50 hover:text-destructive"
                          title={t("access.removeTitle", { name: b.name, vault: vault.name })} aria-label={t("access.removeTitle", { name: b.name, vault: vault.name })}
                          disabled={removeAccessMutation.isPending}
                          onClick={() => { if (confirm(t("access.removeConfirm", { name: b.name, vault: vault.name }))) removeAccessMutation.mutate(vault.id); }}>
                          <X className="h-4 w-4" aria-hidden />
                        </Button>
                      </div>
                    </div>
                    {changeKeyVaultId === vault.id && (
                      <div className="mt-3 rounded-lg border border-border bg-surface p-4">
                        <AccessKeyForm
                          submitLabel={t("access.updateKey")}
                          initialHint={vault.hint}
                          about={[b.name, b.email, vault.name]}
                          onCancel={() => setChangeKeyVaultId(null)}
                          onSubmit={async (accessKey, hint) => {
                            await saveAccessKey(vault.id, accessKey, hint);
                            toast({ title: t("access.keyUpdated"), variant: "success" });
                            setChangeKeyVaultId(null);
                          }}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}

          {!showGrantForm && (
            <Button variant="outline" onClick={() => setShowGrantForm(true)}>
              <Plus className="h-4 w-4" aria-hidden /> {t("access.grantVault")}
            </Button>
          )}

          {showGrantForm && (
            <div className="space-y-5 rounded-lg border border-border bg-surface p-4">
              <Select label={t("access.vault")} value={grantVaultId} onChange={(e) => setGrantVaultId(e.target.value)}>
                <option value="">{t("access.selectVault")}</option>
                {availableVaults.map((vault) => (
                  <option key={vault.id} value={vault.id}>{vault.name}</option>
                ))}
              </Select>
              <AccessKeyForm
                submitLabel={t("access.grant")}
                about={[b.name, b.email, availableVaults.find((v) => v.id === grantVaultId)?.name ?? ""]}
                disabled={!grantVaultId}
                onCancel={() => { setShowGrantForm(false); setGrantVaultId(""); }}
                onSubmit={async (accessKey, hint) => {
                  await saveAccessKey(grantVaultId, accessKey, hint);
                  toast({ title: t("access.granted"), variant: "success" });
                  setShowGrantForm(false);
                  setGrantVaultId("");
                }}
              />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

// ─── Trusted contacts tab ──────────────────────────────────────────────────

interface TCFormValues {
  name: string; email: string; phone: string;
  notify_on_final_warning: boolean; can_abort: boolean;
  language: Language;
}

function defaultTCValues(locale: Language, tc?: TrustedContact): TCFormValues {
  return {
    name: tc?.name ?? "", email: tc?.email ?? "", phone: tc?.phone ?? "",
    notify_on_final_warning: tc?.notify_on_final_warning ?? false,
    can_abort: tc?.can_abort ?? false,
    language: tc?.language ?? locale,
  };
}

function TCForm({ initial, submitLabel, onSubmit, onCancel, loading, onEmailChange, crossLinkNotice }: {
  initial?: TrustedContact;
  submitLabel: string;
  onSubmit: (v: TCFormValues, photoData: string | null) => void;
  onCancel: () => void;
  loading: boolean;
  onEmailChange?: (email: string) => void;
  crossLinkNotice?: React.ReactNode;
}) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [values, setValues] = useState<TCFormValues>(defaultTCValues(locale, initial));
  const [errors, setErrors] = useState<Partial<Record<keyof TCFormValues, string>>>({});
  const [photoData, setPhotoData] = useState<string | null>(initial?.photo_data ?? null);

  function set<K extends keyof TCFormValues>(key: K, value: TCFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    if (key === "email") onEmailChange?.(value as string);
  }

  function validate(): boolean {
    const errs: typeof errors = {};
    if (!values.name.trim()) errs.name = tc("nameRequired");
    if (!values.email.trim()) errs.email = t("form.emailRequired");
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) errs.email = t("form.emailInvalid");
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (validate()) onSubmit(values, photoData); }} className="space-y-5">
      <PhotoField name={values.name} photo={photoData} onChange={setPhotoData} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Input label={t("form.fullName")} placeholder={t("form.fullNamePlaceholder")} value={values.name}
          onChange={(e) => set("name", e.target.value)} error={errors.name} />
        <Input label={tc("emailAddress")} type="email" placeholder={t("form.emailPlaceholder")} value={values.email}
          onChange={(e) => set("email", e.target.value)} error={errors.email} />
      </div>
      <Input label={t("form.phone")} type="tel" placeholder={t("form.phonePlaceholder")}
        value={values.phone} onChange={(e) => set("phone", e.target.value)} />
      <LanguageSelect label={tc("emailLanguage")} hint={t("trusted.emailLanguageHint")} value={values.language}
        onChange={(v) => set("language", v)} />
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-text-primary">{t("trusted.permissions")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <CheckboxCard checked={values.notify_on_final_warning} onChange={(v) => set("notify_on_final_warning", v)}
            label={t("trusted.notifyLabel")} description={t("trusted.notifyDescription")} />
          <CheckboxCard checked={values.can_abort} onChange={(v) => set("can_abort", v)}
            label={t("trusted.abortLabel")} description={t("trusted.abortDescription")} />
        </div>
      </fieldset>
      {crossLinkNotice}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>{tc("cancel")}</Button>
        <Button type="submit" loading={loading}>{submitLabel}</Button>
      </div>
    </form>
  );
}

function TrustedContactRow({ contact }: { contact: TrustedContact }) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);

  const updateMutation = useMutation({
    mutationFn: ({ values, photoData }: { values: TCFormValues; photoData: string | null }) =>
      api.updateTrustedContact(contact.id, {
        name: values.name.trim(), email: values.email.trim(),
        phone: values.phone.trim() || undefined,
        notify_on_final_warning: values.notify_on_final_warning,
        can_abort: values.can_abort,
        photo_data: photoData ?? undefined,
        language: values.language,
      }),
    onSuccess: () => {
      toast({ title: t("trusted.updated"), variant: "success" });
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ["trusted-contacts"] });
    },
    onError: (err) => toast({ title: err instanceof APIError ? err.message : t("errors.update"), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.deleteTrustedContact(contact.id),
    onSuccess: () => { toast({ title: t("trusted.removed") }); queryClient.invalidateQueries({ queryKey: ["trusted-contacts"] }); },
    onError: (err) => toast({ title: err instanceof APIError ? err.message : t("errors.remove"), variant: "destructive" }),
  });

  const activePerms = [
    contact.notify_on_final_warning && t("trusted.notified"),
    contact.can_abort && t("trusted.canAbort"),
  ].filter(Boolean) as string[];

  if (editing) {
    return (
      <li className="px-4 py-5 sm:px-5">
        <h2 className="mb-5 text-lg font-bold text-text-primary">{t("trusted.editTitle")}</h2>
        <TCForm initial={contact} submitLabel={tc("saveChanges")}
          onSubmit={(values, photoData) => updateMutation.mutate({ values, photoData })}
          onCancel={() => setEditing(false)} loading={updateMutation.isPending} />
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4 sm:px-5">
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-4">
        <Avatar name={contact.name} photo={contact.photo_data} className="h-11 w-11" />
        <div className="min-w-0">
          <p className="text-base font-semibold text-text-primary [overflow-wrap:anywhere]">{contact.name}</p>
          <p className="text-sm text-text-muted [overflow-wrap:anywhere]">
            {contact.email}{contact.phone && <> · {contact.phone}</>}
          </p>
          {activePerms.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {activePerms.map((label) => <Badge key={label} tone="primary">{label}</Badge>)}
            </div>
          ) : (
            <p className="mt-1 text-sm text-warning-700">{t("trusted.noPermissions")}</p>
          )}
        </div>
      </div>
      <div className="ml-auto flex flex-shrink-0 items-center gap-1">
        <Button size="icon" variant="ghost" title={tc("edit")} aria-label={`${tc("edit")}: ${contact.name}`} onClick={() => setEditing(true)}>
          <Pencil className="h-4 w-4" aria-hidden />
        </Button>
        <Button size="icon" variant="ghost" className="hover:bg-destructive-50 hover:text-destructive"
          title={t("trusted.remove")} aria-label={`${t("trusted.remove")}: ${contact.name}`} disabled={deleteMutation.isPending}
          onClick={() => { if (confirm(t("trusted.removeConfirm", { name: contact.name }))) deleteMutation.mutate(); }}>
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function TrustedContactsTab({ tabs }: { tabs: React.ReactNode }) {
  const t = useTranslations("contacts");
  const [showAdd, setShowAdd] = useState(false);
  const [pendingEmail, setPendingEmail] = useState("");
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["trusted-contacts"],
    queryFn: () => api.listTrustedContacts() as Promise<TrustedContact[]>,
  });
  const contacts = data ?? [];

  const beneficiaries = (queryClient.getQueryData<Beneficiary[]>(["beneficiaries"]) ?? []);
  const emailLower = pendingEmail.trim().toLowerCase();
  const alreadyBeneficiary = emailLower.length > 4 && beneficiaries.some(
    (b) => b.email.toLowerCase() === emailLower
  );

  const createMutation = useMutation({
    mutationFn: ({ values, photoData }: { values: TCFormValues; photoData: string | null }) =>
      api.createTrustedContact({
        name: values.name.trim(), email: values.email.trim(),
        phone: values.phone.trim() || undefined,
        notify_on_final_warning: values.notify_on_final_warning,
        can_abort: values.can_abort,
        photo_data: photoData ?? undefined,
        language: values.language,
      }),
    onSuccess: () => {
      toast({ title: t("trusted.added"), variant: "success" });
      setShowAdd(false);
      setPendingEmail("");
      queryClient.invalidateQueries({ queryKey: ["trusted-contacts"] });
    },
    onError: (err) => toast({ title: err instanceof APIError ? err.message : t("errors.add"), variant: "destructive" }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {tabs}
        {!showAdd && contacts.length > 0 && (
          <Button onClick={() => setShowAdd(true)}>
            <Plus className="h-4 w-4" aria-hidden /> {t("trusted.add")}
          </Button>
        )}
      </div>

      {showAdd && (
        <Card>
          <CardContent>
            <h2 className="text-lg font-bold text-text-primary">{t("trusted.addTitle")}</h2>
            <p className="mb-5 mt-1 text-sm text-text-secondary">{t("trusted.addSubtitle")}</p>
            <TCForm submitLabel={t("trusted.add")}
              onSubmit={(values, photoData) => createMutation.mutate({ values, photoData })}
              onCancel={() => { setShowAdd(false); setPendingEmail(""); }}
              loading={createMutation.isPending}
              onEmailChange={setPendingEmail}
              crossLinkNotice={alreadyBeneficiary && <Notice>{t("trusted.alreadyBeneficiary")}</Notice>} />
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <ListSkeleton />
      ) : contacts.length > 0 ? (
        <ul className={listClass}>
          {contacts.map((contact) => <TrustedContactRow key={contact.id} contact={contact} />)}
        </ul>
      ) : !showAdd && (
        <EmptyState
          title={t("trusted.emptyTitle")}
          action={<Button onClick={() => setShowAdd(true)}>{t("trusted.addTitle")}</Button>}
        >
          {t("trusted.emptyBody")}
        </EmptyState>
      )}

      <Explainer title={t("trusted.whatIs")}>
        <p>{t.rich("trusted.explainer", { b: strong })}</p>
        <p>{t("trusted.both")}</p>
      </Explainer>
    </div>
  );
}

// ─── Shared skeleton ───────────────────────────────────────────────────────

function ListSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2].map((i) => <div key={i} className="skeleton h-20 rounded-lg" />)}
    </div>
  );
}

// ─── Page ──────────────────────────────────────────────────────────────────

export default function ContactsPage() {
  const t = useTranslations("contacts");
  const searchParams = useSearchParams();
  const router = useRouter();
  const rawTab = searchParams.get("tab");
  const activeTab: Tab = rawTab === "trusted-contacts" ? "trusted-contacts" : "beneficiaries";

  function handleTabChange(tab: Tab) {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "beneficiaries") params.delete("tab");
    else params.set("tab", tab);
    router.replace(`/contacts?${params.toString()}`, { scroll: false });
  }

  const tabs = <TabBar active={activeTab} onChange={handleTabChange} />;

  return (
    <div className="space-y-8">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {activeTab === "beneficiaries" ? <BeneficiariesTab tabs={tabs} /> : <TrustedContactsTab tabs={tabs} />}
    </div>
  );
}
