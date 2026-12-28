"use client";

import { useState, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, useRouter } from "next/navigation";
import Cropper from "react-easy-crop";
import type { Point, Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import {
  LockKeyhole,
  Plus,
  Users,
  Mail,
  Trash2,
  RefreshCw,
  MailCheck,
  Pencil,
  Info,
  Camera,
  Lock,
  X,
  ChevronDown,
  Key,
  ShieldCheck,
  Phone,
  Bell,
  Ban,
  CheckCircle2,
} from "lucide-react";
import { api, APIError } from "@/lib/api";
import { getMEK, unwrapCEK, wrapCEKForBeneficiary } from "@/lib/crypto";
import { AccessKeyForm } from "@/components/access-key-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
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
  return (
    <div className="flex gap-1 rounded-lg border border-border bg-surface-muted p-1 w-fit">
      {(
        [
          { id: "beneficiaries", label: t("tabs.beneficiaries"), icon: Users },
          { id: "trusted-contacts", label: t("tabs.trusted"), icon: ShieldCheck },
        ] as { id: Tab; label: string; icon: React.ElementType }[]
      ).map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          className={cn(
            "flex items-center gap-2 px-4 py-1.5 rounded-md text-sm font-medium transition-colors",
            active === id
              ? "bg-surface text-text-primary shadow-sm"
              : "text-text-muted hover:text-text-secondary"
          )}
        >
          <Icon className="h-3.5 w-3.5" />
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
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="relative flex-1">
        <Cropper image={imageSrc} crop={crop} zoom={zoom} aspect={1} cropShape="round"
          showGrid={false} onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={onCropComplete} />
      </div>
      <div className="flex flex-col gap-3 px-6 py-5 bg-black/80 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <span className="text-white/60 text-xs w-10">{t("photo.zoom")}</span>
          <input type="range" min={1} max={3} step={0.01} value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-white" />
        </div>
        <div className="flex gap-3">
          <button onClick={onCancel}
            className="flex-1 rounded-lg border border-white/20 py-2.5 text-sm text-white/80 hover:bg-white/10 transition-colors">
            {tc("cancel")}
          </button>
          <button onClick={handleConfirm}
            className="flex-1 rounded-lg bg-white py-2.5 text-sm font-semibold text-black hover:bg-white/90 transition-colors">
            {t("photo.use")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Beneficiaries tab ─────────────────────────────────────────────────────

const makeAddBeneficiarySchema = (messages: { name: string; email: string }) => z.object({
  name: z.string().min(1, messages.name).max(100),
  email: z.string().email(messages.email),
  relationship: z.string().max(100).optional(),
});
type AddBeneficiaryForm = z.infer<ReturnType<typeof makeAddBeneficiarySchema>>;

function BeneficiariesTab() {
  const t = useTranslations("contacts");
  const [showAdd, setShowAdd] = useState(false);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["beneficiaries"],
    queryFn: () => api.listBeneficiaries() as Promise<Beneficiary[]>,
  });
  const beneficiaries = data ?? [];

  return (
    <div className="space-y-4">
      {/* Persistent explainer */}
      <div className="rounded-lg border border-border bg-surface-muted/60 px-4 py-3.5 space-y-2.5">
        <p className="text-xs font-semibold text-text-primary uppercase tracking-wide">{t("beneficiaries.whatIs")}</p>
        <p className="text-xs text-text-secondary leading-relaxed">
          {t.rich("beneficiaries.explainer", { b: (c) => <span className="font-medium text-text-primary">{c}</span> })}
        </p>
        <p className="text-xs text-text-muted">
          {t("beneficiaries.alsoTrusted")}
        </p>
      </div>

      <div className="flex items-center justify-end">
        <Button onClick={() => setShowAdd(true)} className="gap-2" size="sm">
          <Plus className="h-4 w-4" /> {t("beneficiaries.add")}
        </Button>
      </div>

      {showAdd && (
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
      ) : beneficiaries.length === 0 && !showAdd ? (
        <EmptyBeneficiaries onAddClick={() => setShowAdd(true)} />
      ) : (
        <div className="space-y-3">
          {beneficiaries.map((b) => <BeneficiaryCard key={b.id} beneficiary={b} />)}
        </div>
      )}

      {beneficiaries.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-surface-muted px-4 py-3">
          <Info className="h-4 w-4 text-text-muted flex-shrink-0 mt-0.5" />
          <p className="text-xs text-text-secondary leading-relaxed">
            {t.rich("beneficiaries.nextStep", { b: (c) => <span className="font-semibold">{c}</span> })}
          </p>
        </div>
      )}
    </div>
  );
}

function AddBeneficiaryForm({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [language, setLanguage] = useState<Language>(locale);
  const [photoData, setPhotoData] = useState<string | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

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
    }),
    onSuccess: () => { toast({ title: t("beneficiaries.added"), variant: "success" }); onAdded(); },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("errors.add"), variant: "destructive" });
    },
  });

  function handlePhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCropSrc(URL.createObjectURL(file));
    e.target.value = "";
  }

  return (
    <>
      {cropSrc && (
        <PhotoCropDialog imageSrc={cropSrc}
          onCancel={() => { URL.revokeObjectURL(cropSrc); setCropSrc(null); }}
          onCrop={(dataUrl) => { URL.revokeObjectURL(cropSrc); setCropSrc(null); setPhotoData(dataUrl); }} />
      )}
      <Card>
        <CardContent className="pt-5">
          <h2 className="text-base font-medium text-text-primary mb-1">{t("beneficiaries.addTitle")}</h2>
          <p className="text-xs text-text-muted mb-4">{t("beneficiaries.addSubtitle")}</p>
          <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-4">
            <div className="flex items-center gap-4">
              <button type="button" onClick={() => photoInputRef.current?.click()}
                className="relative h-14 w-14 rounded-full bg-primary-50 flex items-center justify-center flex-shrink-0 group overflow-hidden">
                {photoData
                  ? <img src={photoData} alt={t("photo.alt")} className="h-full w-full object-cover" /> // eslint-disable-line @next/next/no-img-element
                  : <span className="text-lg font-semibold text-primary">{nameValue.charAt(0).toUpperCase() || "?"}</span>}
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <Camera className="h-5 w-5 text-white" />
                </div>
              </button>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
                <Input label={t("form.fullName")} placeholder={t("form.fullNamePlaceholder")} error={errors.name?.message} {...register("name")} />
                <Input label={tc("emailAddress")} type="email" placeholder={t("form.emailPlaceholder")} error={errors.email?.message} {...register("email")} />
              </div>
            </div>
            <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={handlePhotoFile} />
            <Input label={t("form.relationship")} placeholder={t("form.relationshipPlaceholder")} error={errors.relationship?.message} {...register("relationship")} />
            <LanguageSelect label={tc("emailLanguage")} hint={t("form.emailLanguageHint")} value={language} onChange={setLanguage} />
            {alreadyTrustedContact && (
              <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5">
                <Info className="h-3.5 w-3.5 text-amber-600 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-amber-800 leading-relaxed">
                  {t("beneficiaries.alreadyTrusted")}
                </p>
              </div>
            )}
            <div className="flex gap-2 justify-end">
              <Button type="button" variant="ghost" onClick={onClose}>{tc("cancel")}</Button>
              <Button type="submit" loading={mutation.isPending}>{t("beneficiaries.add")}</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </>
  );
}

function BeneficiaryCard({ beneficiary: b }: { beneficiary: Beneficiary }) {
  const t = useTranslations("contacts");
  const tc = useTranslations("common");
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(b.name);
  const [email, setEmail] = useState(b.email);
  const [relationship, setRelationship] = useState(b.relationship ?? "");
  const [language, setLanguage] = useState<Language>(b.language);
  const [photoData, setPhotoData] = useState<string | null>(b.photo_data ?? null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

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
    }),
    onSuccess: () => {
      toast({ title: t("beneficiaries.updated"), variant: "success" });
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ["beneficiaries"] });
    },
    onError: (err) => toast({ title: err instanceof APIError ? err.message : t("errors.update"), variant: "destructive" }),
  });

  function handlePhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCropSrc(URL.createObjectURL(file));
    e.target.value = "";
  }

  if (editing) {
    return (
      <>
        {cropSrc && (
          <PhotoCropDialog imageSrc={cropSrc}
            onCancel={() => { URL.revokeObjectURL(cropSrc); setCropSrc(null); }}
            onCrop={(dataUrl) => { URL.revokeObjectURL(cropSrc); setCropSrc(null); setPhotoData(dataUrl); }} />
        )}
        <div className="rounded-lg border border-border bg-surface px-4 py-4 space-y-3">
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => photoInputRef.current?.click()}
              className="relative h-14 w-14 rounded-full bg-primary-50 flex items-center justify-center flex-shrink-0 group overflow-hidden">
              {photoData
                ? <img src={photoData} alt={t("photo.alt")} className="h-full w-full object-cover" /> // eslint-disable-line @next/next/no-img-element
                : <span className="text-lg font-semibold text-primary">{name.charAt(0).toUpperCase()}</span>}
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <Camera className="h-5 w-5 text-white" />
              </div>
            </button>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
              <Input label={t("form.fullName")} value={name} onChange={(e) => setName(e.target.value)} />
              <Input label={tc("emailAddress")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={handlePhotoFile} />
          <Input label={t("form.relationship")} value={relationship} onChange={(e) => setRelationship(e.target.value)} placeholder={t("form.relationshipPlaceholderShort")} />
          <LanguageSelect label={tc("emailLanguage")} hint={t("form.emailLanguageHint")} value={language} onChange={setLanguage} />
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setEditing(false)}>{tc("cancel")}</Button>
            <Button loading={updateMutation.isPending} onClick={() => updateMutation.mutate()}>{tc("saveChanges")}</Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-surface">
      <div className="flex items-center justify-between px-4 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-full bg-primary-50 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {photoData
              ? <img src={photoData} alt={b.name} className="h-full w-full object-cover" /> // eslint-disable-line @next/next/no-img-element
              : <span className="text-sm font-semibold text-primary">{b.name.charAt(0).toUpperCase()}</span>}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary truncate">{b.name}</p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Mail className="h-3 w-3 text-text-muted flex-shrink-0" />
              <span className="text-xs text-text-muted truncate">{b.email}</span>
            </div>
            {b.relationship && <span className="text-xs text-text-muted">{b.relationship}</span>}
            <button
              className="flex items-center gap-1 mt-1 text-xs text-text-secondary hover:text-text-primary transition-colors"
              onClick={() => { setShowVaultAccess((v) => !v); if (showVaultAccess) setShowGrantForm(false); }}
            >
              <Lock className="h-3 w-3 flex-shrink-0" />
              <span>{t("access.title")}</span>
              <ChevronDown className={`h-3 w-3 transition-transform ${showVaultAccess ? "rotate-180" : ""}`} />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0 ml-3">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-surface-muted text-text-muted">
            {b.email_confirmed
              ? <><CheckCircle2 className="h-3 w-3 text-success-600" /> {t("beneficiaries.confirmed")}</>
              : <><MailCheck className="h-3 w-3" /> {t("beneficiaries.invited")}</>}
          </span>
          <Button size="icon" variant="ghost" className="h-8 w-8" title={tc("edit")} onClick={() => setEditing(true)}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button size="icon" variant="ghost" className="h-8 w-8" title={t("beneficiaries.resend")}
            loading={resendMutation.isPending} onClick={() => resendMutation.mutate()}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
          <Button size="icon" variant="ghost"
            className="h-8 w-8 text-text-muted hover:text-destructive hover:bg-destructive-50"
            title={t("beneficiaries.remove")} loading={deleteMutation.isPending}
            onClick={() => { if (confirm(t("beneficiaries.removeConfirm", { name: b.name }))) deleteMutation.mutate(); }}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {showVaultAccess && (
        <div className="border-t border-border px-4 py-3 space-y-2">
          <p className="text-xs font-medium text-text-muted uppercase tracking-wide">{t("access.title")}</p>
          {assignedVaults.length === 0
            ? <p className="text-xs text-text-muted">{t("access.none")}</p>
            : (
              <div className="space-y-2">
                {assignedVaults.map((vault) => (
                  <div key={vault.id}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <LockKeyhole className="h-4 w-4 flex-shrink-0 text-text-muted" />
                        <span className="text-sm text-text-primary truncate">{vault.name}</span>
                        {vault.tier && (
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0 ${
                            vault.tier === "primary"   ? "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400" :
                            vault.tier === "secondary" ? "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400" :
                                                         "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400"
                          }`}>
                            {vault.tier === "primary" ? t("tier.primary") : vault.tier === "secondary" ? t("tier.secondary") : t("tier.tertiary")}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-text-muted hover:text-text-primary"
                          title={t("access.changeKey", { vault: vault.name })}
                          onClick={() => setChangeKeyVaultId(changeKeyVaultId === vault.id ? null : vault.id)}>
                          <Key className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7 text-text-muted hover:text-destructive"
                          title={t("access.removeTitle", { name: b.name, vault: vault.name })}
                          loading={removeAccessMutation.isPending}
                          onClick={() => { if (confirm(t("access.removeConfirm", { name: b.name, vault: vault.name }))) removeAccessMutation.mutate(vault.id); }}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    {changeKeyVaultId === vault.id && (
                      <div className="mt-2 pl-6">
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
                  </div>
                ))}
              </div>
            )}

          {!showGrantForm && (
            <Button variant="ghost" className="h-8 text-xs gap-1.5 px-2 -ml-2 mt-1" onClick={() => setShowGrantForm(true)}>
              <Plus className="h-3.5 w-3.5" /> {t("access.grantVault")}
            </Button>
          )}

          {showGrantForm && (
            <div className="border border-border rounded-lg px-3 py-3 space-y-3 mt-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-text-secondary">{t("access.vault")}</label>
                <select className="w-full text-sm rounded-md border border-border bg-surface px-3 py-1.5 text-text-primary"
                  value={grantVaultId} onChange={(e) => setGrantVaultId(e.target.value)}>
                  <option value="">{t("access.selectVault")}</option>
                  {availableVaults.map((vault) => (
                    <option key={vault.id} value={vault.id}>{vault.name}</option>
                  ))}
                </select>
              </div>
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
    </div>
  );
}

function EmptyBeneficiaries({ onAddClick }: { onAddClick: () => void }) {
  const t = useTranslations("contacts");
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center py-14 gap-4">
        <div className="h-12 w-12 rounded-full bg-primary-50 flex items-center justify-center">
          <Users className="h-6 w-6 text-primary" />
        </div>
        <div className="text-center">
          <p className="text-sm font-medium text-text-primary">{t("beneficiaries.emptyTitle")}</p>
          <p className="text-xs text-text-muted mt-1 max-w-xs">
            {t("beneficiaries.emptyBody")}
          </p>
        </div>
        <Button onClick={onAddClick} className="gap-2">
          <Plus className="h-4 w-4" /> {t("beneficiaries.addFirst")}
        </Button>
      </CardContent>
    </Card>
  );
}

// ─── Trusted contacts tab ──────────────────────────────────────────────────

function PermissionToggle({ checked, onChange, icon: Icon, label, description }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  icon: React.ElementType;
  label: string;
  description: string;
}) {
  return (
    <button type="button" onClick={() => onChange(!checked)}
      className={`flex items-start gap-3 w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
        checked ? "border-primary bg-primary-50 text-primary-700" : "border-border bg-surface text-text-secondary hover:bg-surface-muted"
      }`}>
      <Icon className={`h-4 w-4 mt-0.5 flex-shrink-0 ${checked ? "text-primary" : "text-text-muted"}`} />
      <div className="min-w-0">
        <p className={`text-xs font-medium ${checked ? "text-primary-700" : "text-text-primary"}`}>{label}</p>
        <p className="text-xs text-text-muted mt-0.5 leading-relaxed">{description}</p>
      </div>
      <div className={`ml-auto flex-shrink-0 h-4 w-4 rounded-sm border mt-0.5 flex items-center justify-center transition-colors ${
        checked ? "bg-primary border-primary" : "border-border"
      }`}>
        {checked && <X className="h-2.5 w-2.5 text-white" strokeWidth={3} />}
      </div>
    </button>
  );
}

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
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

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

  function handlePhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCropSrc(URL.createObjectURL(file));
    e.target.value = "";
  }

  return (
    <>
      {cropSrc && (
        <PhotoCropDialog imageSrc={cropSrc}
          onCancel={() => { URL.revokeObjectURL(cropSrc); setCropSrc(null); }}
          onCrop={(dataUrl) => { URL.revokeObjectURL(cropSrc); setCropSrc(null); setPhotoData(dataUrl); }} />
      )}
      <form onSubmit={(e) => { e.preventDefault(); if (validate()) onSubmit(values, photoData); }} className="space-y-4">
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => photoInputRef.current?.click()}
            className="relative h-14 w-14 rounded-full bg-primary-50 flex items-center justify-center flex-shrink-0 group overflow-hidden">
            {photoData
              ? <img src={photoData} alt={t("photo.alt")} className="h-full w-full object-cover" /> // eslint-disable-line @next/next/no-img-element
              : <span className="text-lg font-semibold text-primary">{values.name.charAt(0).toUpperCase() || "?"}</span>}
            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <Camera className="h-5 w-5 text-white" />
            </div>
          </button>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
            <Input label={t("form.fullName")} placeholder={t("form.fullNamePlaceholder")} value={values.name}
              onChange={(e) => set("name", e.target.value)} error={errors.name} />
            <Input label={tc("emailAddress")} type="email" placeholder={t("form.emailPlaceholder")} value={values.email}
              onChange={(e) => set("email", e.target.value)} error={errors.email} />
          </div>
        </div>
        <input ref={photoInputRef} type="file" accept="image/*" className="hidden" onChange={handlePhotoFile} />
        <Input label={t("form.phone")} type="tel" placeholder={t("form.phonePlaceholder")}
          value={values.phone} onChange={(e) => set("phone", e.target.value)} />
        <LanguageSelect label={tc("emailLanguage")} hint={t("trusted.emailLanguageHint")} value={values.language}
          onChange={(v) => set("language", v)} />
        <div>
          <p className="text-xs font-medium text-text-secondary mb-2">{t("trusted.permissions")}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <PermissionToggle checked={values.notify_on_final_warning} onChange={(v) => set("notify_on_final_warning", v)}
              icon={Bell} label={t("trusted.notifyLabel")}
              description={t("trusted.notifyDescription")} />
            <PermissionToggle checked={values.can_abort} onChange={(v) => set("can_abort", v)}
              icon={Ban} label={t("trusted.abortLabel")}
              description={t("trusted.abortDescription")} />
          </div>
        </div>
        {crossLinkNotice}
        <div className="flex gap-2 justify-end pt-1">
          <Button type="button" variant="ghost" onClick={onCancel}>{tc("cancel")}</Button>
          <Button type="submit" loading={loading}>{submitLabel}</Button>
        </div>
      </form>
    </>
  );
}

function TrustedContactCard({ contact }: { contact: TrustedContact }) {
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
    contact.notify_on_final_warning && { icon: Bell, label: t("trusted.notified") },
    contact.can_abort && { icon: Ban, label: t("trusted.canAbort") },
  ].filter(Boolean) as { icon: React.ElementType; label: string }[];

  if (editing) {
    return (
      <div className="rounded-lg border border-border bg-surface px-4 py-4">
        <h3 className="text-sm font-medium text-text-primary mb-4">{t("trusted.editTitle")}</h3>
        <TCForm initial={contact} submitLabel={tc("saveChanges")}
          onSubmit={(values, photoData) => updateMutation.mutate({ values, photoData })}
          onCancel={() => setEditing(false)} loading={updateMutation.isPending} />
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-surface">
      <div className="flex items-start justify-between px-4 py-3.5 gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-9 w-9 rounded-full bg-primary-50 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {contact.photo_data
              ? <img src={contact.photo_data} alt={contact.name} className="h-full w-full object-cover" /> // eslint-disable-line @next/next/no-img-element
              : <span className="text-sm font-semibold text-primary">{contact.name.charAt(0).toUpperCase()}</span>}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary">{contact.name}</p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <Mail className="h-3 w-3 text-text-muted flex-shrink-0" />
              <span className="text-xs text-text-muted truncate">{contact.email}</span>
            </div>
            {contact.phone && (
              <div className="flex items-center gap-1.5 mt-0.5">
                <Phone className="h-3 w-3 text-text-muted flex-shrink-0" />
                <span className="text-xs text-text-muted">{contact.phone}</span>
              </div>
            )}
            {activePerms.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {activePerms.map(({ icon: Icon, label }) => (
                  <span key={label} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-primary-50 text-primary-700">
                    <Icon className="h-3 w-3" />{label}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-text-muted mt-1">{t("trusted.noPermissions")}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 flex-shrink-0">
          <Button size="icon" variant="ghost" className="h-8 w-8" title={tc("edit")} onClick={() => setEditing(true)}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button size="icon" variant="ghost"
            className="h-8 w-8 text-text-muted hover:text-destructive hover:bg-destructive-50"
            title={t("trusted.remove")} loading={deleteMutation.isPending}
            onClick={() => { if (confirm(t("trusted.removeConfirm", { name: contact.name }))) deleteMutation.mutate(); }}>
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}

function TrustedContactsTab() {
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
    <div className="space-y-4">
      {/* Persistent explainer */}
      <div className="rounded-lg border border-border bg-surface-muted/60 px-4 py-3.5 space-y-2.5">
        <p className="text-xs font-semibold text-text-primary uppercase tracking-wide">{t("trusted.whatIs")}</p>
        <p className="text-xs text-text-secondary leading-relaxed">
          {t.rich("trusted.explainer", { b: (c) => <span className="font-medium text-text-primary">{c}</span> })}
        </p>
        <p className="text-xs text-text-muted">
          {t("trusted.both")}
        </p>
      </div>

      <div className="flex items-center justify-end">
        {!showAdd && (
          <Button onClick={() => setShowAdd(true)} className="gap-2" size="sm">
            <Plus className="h-4 w-4" /> {t("trusted.add")}
          </Button>
        )}
      </div>

      {showAdd && (
        <Card>
          <CardContent className="pt-5">
            <h2 className="text-base font-medium text-text-primary mb-1">{t("trusted.addTitle")}</h2>
            <p className="text-xs text-text-muted mb-4">
              {t("trusted.addSubtitle")}
            </p>
            <TCForm submitLabel={t("trusted.add")}
              onSubmit={(values, photoData) => createMutation.mutate({ values, photoData })}
              onCancel={() => { setShowAdd(false); setPendingEmail(""); }}
              loading={createMutation.isPending}
              onEmailChange={setPendingEmail}
              crossLinkNotice={alreadyBeneficiary && (
                <div className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5">
                  <Info className="h-3.5 w-3.5 text-amber-600 flex-shrink-0 mt-0.5" />
                  <p className="text-xs text-amber-800 leading-relaxed">
                    {t("trusted.alreadyBeneficiary")}
                  </p>
                </div>
              )} />
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <ListSkeleton />
      ) : contacts.length === 0 && !showAdd ? (
        <EmptyTrustedContacts onAddClick={() => setShowAdd(true)} />
      ) : (
        <div className="space-y-3">
          {contacts.map((contact) => <TrustedContactCard key={contact.id} contact={contact} />)}
        </div>
      )}
    </div>
  );
}

function EmptyTrustedContacts({ onAddClick }: { onAddClick: () => void }) {
  const t = useTranslations("contacts");
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center py-12 gap-4">
        <div className="h-12 w-12 rounded-full bg-primary-50 flex items-center justify-center">
          <ShieldCheck className="h-6 w-6 text-primary" />
        </div>
        <div className="text-center">
          <p className="text-sm font-medium text-text-primary">{t("trusted.emptyTitle")}</p>
          <p className="text-xs text-text-muted mt-1 max-w-sm">
            {t("trusted.emptyBody")}
          </p>
        </div>
        <Button onClick={onAddClick} className="gap-2">
          <Plus className="h-4 w-4" /> {t("trusted.addTitle")}
        </Button>
      </CardContent>
    </Card>
  );
}

// ─── Shared skeleton ───────────────────────────────────────────────────────

function ListSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2].map((i) => <div key={i} className="h-16 rounded-lg skeleton" />)}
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">{t("title")}</h1>
        <p className="text-sm text-text-secondary mt-1">
          {t("subtitle")}
        </p>
      </div>

      <TabBar active={activeTab} onChange={handleTabChange} />

      {activeTab === "beneficiaries" ? <BeneficiariesTab /> : <TrustedContactsTab />}
    </div>
  );
}
