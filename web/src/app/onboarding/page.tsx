"use client";

import { DEFAULT_APP_NAME } from "@/lib/brand";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/store/auth";
import { ShieldEllipsis as Shield, CheckCircle2, ArrowRight, LockKeyhole as Vault, Users, Bell, Key, Lock, KeyRound, Copy, Eye, ShieldCheck } from "lucide-react";
import { AccessKeyForm } from "@/components/access-key-form";
import { Button } from "@/components/ui/button";
import { Input, NumberInput } from "@/components/ui/input";
import QRCode from "qrcode";
import { api, APIError } from "@/lib/api";
import { getMEK, generateCEK, wrapCEK, unwrapCEK, wrapCEKForBeneficiary, generateRecoveryMnemonic, validateRecoveryMnemonic, wrapMEKWithRecoveryKey } from "@/lib/crypto";
import type { Beneficiary } from "@/types";
import { toast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useLocale, useTranslations } from "next-intl";
import { LanguageSelect, LanguageSwitcher } from "@/components/language-switcher";
import type { Language } from "@/i18n/config";
import { useFormat } from "@/i18n/use-format";

const STEPS = [
  { id: "welcome",     title: "Welcome",                 icon: Shield },
  { id: "vault",       title: "Create your first vault", icon: Vault },
  { id: "beneficiary", title: "Add a beneficiary",       icon: Users },
  { id: "access",      title: "Grant vault access",      icon: Key },
  { id: "switch",      title: "Set up your switch",      icon: Bell },
  { id: "mfa",         title: "Secure your account",     icon: ShieldCheck },
  { id: "recovery",    title: "Save your recovery key",  icon: KeyRound },
  { id: "done",        title: "You're all set",          icon: CheckCircle2 },
];

const STEP_STORAGE_KEY = "dearones_onboarding_step";

export default function OnboardingPage() {
  const t = useTranslations("onboarding");
  const router = useRouter();
  const { refresh, logout } = useAuthStore();
  const [step, setStep] = useState(0);
  const [stepReady, setStepReady] = useState(false);

  // Restore progress from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem(STEP_STORAGE_KEY);
    if (saved) {
      const n = parseInt(saved, 10);
      if (!isNaN(n) && n > 0 && n < STEPS.length - 1) setStep(n);
    }
    setStepReady(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist step changes
  useEffect(() => {
    if (stepReady) localStorage.setItem(STEP_STORAGE_KEY, String(step));
  }, [step, stepReady]);

  const { data: branding } = useQuery({
    queryKey: ["branding"],
    queryFn: () => api.getBranding(),
    staleTime: Infinity,
  });
  const appName = branding?.app_name || DEFAULT_APP_NAME;
  const [vaultId, setVaultId] = useState<string | null>(null);
  const [beneficiaryId, setBeneficiaryId] = useState<string | null>(null);

  const next = () => setStep((s) => Math.min(s + 1, STEPS.length - 1));
  const skip = () => {
    localStorage.removeItem(STEP_STORAGE_KEY);
    router.push("/dashboard");
  };

  // Refresh token + ensure MEK is present.
  // MEK lives in sessionStorage and is lost on page refresh — redirect to login if missing.
  useEffect(() => {
    refresh().catch(() => {
      logout();
      router.replace("/login");
    });
    if (!getMEK()) {
      router.replace("/login?return=/onboarding");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
      {/* Logo */}
      <div className="mb-8 flex items-center gap-2.5">
        <Shield className="h-6 w-6 text-primary" aria-hidden />
        <span className="text-xl font-semibold text-text-primary">{appName}</span>
      </div>

      {/* Step indicators */}
      <div className="flex items-center gap-1.5 mb-8">
        {STEPS.map((s, i) => (
          <div
            key={s.id}
            className={cn(
              "h-1.5 rounded-full transition-all duration-300",
              i === step
                ? "w-6 bg-primary"
                : i < step
                ? "w-3 bg-primary-300"
                : "w-3 bg-border"
            )}
          />
        ))}
      </div>

      {/* Card */}
      <div className="w-full max-w-md bg-surface rounded-xl shadow-dialog border border-border p-8">
        {step === 0 && <WelcomeStep onNext={next} onSkip={skip} />}
        {step === 1 && (
          <CreateVaultStep
            onNext={(id) => { setVaultId(id); next(); }}
            onSkip={next}
          />
        )}
        {step === 2 && (
          <AddBeneficiaryStep
            onNext={(id) => { setBeneficiaryId(id); next(); }}
            onSkip={next}
          />
        )}
        {step === 3 && (
          <GrantAccessStep
            vaultId={vaultId}
            beneficiaryId={beneficiaryId}
            onNext={next}
            onSkip={next}
          />
        )}
        {step === 4 && <SwitchStep onNext={next} onSkip={next} />}
        {step === 5 && <MFAStep onNext={next} onSkip={next} />}
        {step === 6 && <RecoveryKeyStep onNext={next} onSkip={next} />}
        {step === 7 && <DoneStep onFinish={skip} />}
      </div>

      {/* Skip link */}
      {step > 0 && step < STEPS.length - 1 && (
        <button
          className="mt-4 text-xs text-text-muted hover:text-text-secondary underline underline-offset-2"
          onClick={skip}
        >
          {t("skipSetup")}
        </button>
      )}

      <LanguageSwitcher className="mt-6" />
    </div>
  );
}

// ---- Step components ----

function WelcomeStep({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const t = useTranslations("onboarding");
  return (
    <div className="text-center space-y-5">
      <div className="h-14 w-14 rounded-full bg-primary-50 flex items-center justify-center mx-auto">
        <Shield className="h-7 w-7 text-primary" />
      </div>
      <div>
        <h1 className="text-xl font-semibold text-text-primary">{t("welcome.title")}</h1>
        <p className="text-sm text-text-secondary mt-2">
          {t("welcome.body")}
        </p>
      </div>

      <div className="space-y-2 text-left bg-surface-muted rounded-lg p-4">
        {[
          { icon: Vault, text: t("welcome.vaults") },
          { icon: Users, text: t("welcome.beneficiaries") },
          { icon: Key,   text: t("welcome.access") },
          { icon: Bell,  text: t("welcome.schedule") },
        ].map(({ icon: Icon, text }) => (
          <div key={text} className="flex items-start gap-3">
            <Icon className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
            <p className="text-xs text-text-secondary">{text}</p>
          </div>
        ))}
      </div>

      <Button onClick={onNext} className="w-full gap-2">
        {t("welcome.start")} <ArrowRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

const makeVaultSchema = (nameRequired: string) => z.object({
  name: z.string().min(1, nameRequired).max(100),
  description: z.string().max(500).optional(),
});

function CreateVaultStep({
  onNext,
  onSkip,
}: {
  onNext: (vaultId: string) => void;
  onSkip: () => void;
}) {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(makeVaultSchema(tc("nameRequired"))),
    defaultValues: { name: "", description: "" },
  });

  const mutation = useMutation({
    mutationFn: async (data: { name: string; description?: string }) => {
      const mek = getMEK();
      if (!mek) throw new Error(t("sessionExpired"));
      const cek = await generateCEK();
      const cekEnvelope = await wrapCEK(cek, mek);
      return api.createVault({ name: data.name, description: data.description, cek_envelope: cekEnvelope });
    },
    onSuccess: (v: { id: string }) => onNext(v.id),
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : (err as Error).message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-text-primary">{t("vault.title")}</h2>
        <p className="text-sm text-text-secondary mt-1">
          {t("vault.body")}
        </p>
      </div>

      <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-4">
        <Input
          label={t("vault.nameLabel")}
          placeholder={t("vault.namePlaceholder")}
          error={errors.name?.message}
          {...register("name")}
        />
        <Input
          label={t("vault.descriptionLabel")}
          placeholder={t("vault.descriptionPlaceholder")}
          {...register("description")}
        />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" className="flex-1" onClick={onSkip}>
            {t("skipForNow")}
          </Button>
          <Button type="submit" className="flex-1 gap-1" loading={mutation.isPending}>
            {t("vault.create")} <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}

const makeBeneficiarySchema = (messages: { name: string; email: string }) => z.object({
  name: z.string().min(1, messages.name).max(100),
  email: z.string().email(messages.email),
  relationship: z.string().max(100).optional(),
});

type BeneficiaryForm = z.infer<ReturnType<typeof makeBeneficiarySchema>>;

function AddBeneficiaryStep({ onNext, onSkip }: { onNext: (id: string) => void; onSkip: () => void }) {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [language, setLanguage] = useState<Language>(locale);
  const { register, handleSubmit, formState: { errors } } = useForm<BeneficiaryForm>({
    resolver: zodResolver(makeBeneficiarySchema({ name: tc("nameRequired"), email: tc("invalidEmail") })),
  });

  const mutation = useMutation({
    mutationFn: (data: BeneficiaryForm) =>
      api.createBeneficiary({ ...data, language }) as Promise<Beneficiary>,
    onSuccess: (b: Beneficiary) => {
      toast({ title: t("beneficiary.sent"), variant: "success" });
      onNext(b.id);
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("beneficiary.failed"), variant: "destructive" });
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-text-primary">{t("beneficiary.title")}</h2>
        <p className="text-sm text-text-secondary mt-1">
          {t("beneficiary.body")}
        </p>
      </div>

      <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-4">
        <Input
          label={t("beneficiary.name")}
          placeholder={t("beneficiary.namePlaceholder")}
          error={errors.name?.message}
          {...register("name")}
        />
        <Input
          label={t("beneficiary.email")}
          type="email"
          placeholder={t("beneficiary.emailPlaceholder")}
          error={errors.email?.message}
          {...register("email")}
        />
        <Input
          label={t("beneficiary.relationship")}
          placeholder={t("beneficiary.relationshipPlaceholder")}
          {...register("relationship")}
        />
        <LanguageSelect label={tc("emailLanguage")} hint={t("beneficiary.emailLanguageHint")} value={language} onChange={setLanguage} />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" className="flex-1" onClick={onSkip}>
            {t("skipForNow")}
          </Button>
          <Button type="submit" className="flex-1 gap-1" loading={mutation.isPending}>
            {t("beneficiary.send")} <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}

function GrantAccessStep({
  vaultId,
  beneficiaryId,
  onNext,
  onSkip,
}: {
  vaultId: string | null;
  beneficiaryId: string | null;
  onNext: () => void;
  onSkip: () => void;
}) {
  const t = useTranslations("onboarding");
  const { data: vault } = useQuery({
    queryKey: ["vault", vaultId],
    queryFn: () => api.getVault(vaultId!),
    enabled: !!vaultId,
  });
  const { data: beneficiaries } = useQuery({
    queryKey: ["beneficiaries"],
    queryFn: () => api.listBeneficiaries(),
  });
  const beneficiary = beneficiaries?.find((b) => b.id === beneficiaryId);

  async function handleGrant(accessKey: string, hint: string) {
    if (!vault || !beneficiaryId) throw new Error(t("access.missing"));
    const mek = getMEK();
    if (!mek) throw new Error(t("sessionExpired"));
    const cek = await unwrapCEK(vault.cek_envelope, mek);
    await api.assignBeneficiaryToVault(vault.id, {
      beneficiary_id: beneficiaryId,
      beneficiary_cek_envelope: await wrapCEKForBeneficiary(cek, accessKey),
      hint,
    });
    toast({ title: t("access.granted"), variant: "success" });
    onNext();
  }

  // If either step was skipped, show an informational step
  if (!vaultId || !beneficiaryId) {
    return (
      <div className="space-y-5">
        <div className="h-14 w-14 rounded-full bg-primary-50 flex items-center justify-center mx-auto">
          <Key className="h-7 w-7 text-primary" />
        </div>
        <div className="text-center">
          <h2 className="text-xl font-semibold text-text-primary">{t("access.title")}</h2>
          <p className="text-sm text-text-secondary mt-2">
            {t.rich("access.skippedBody", { b: (c) => <span className="font-medium text-text-primary">{c}</span> })}
          </p>
        </div>
        <div className="bg-surface-muted rounded-lg p-4 text-xs text-text-secondary space-y-1.5">
          <p className="font-medium text-text-primary">{t("access.howTitle")}</p>
          <ol className="list-decimal list-inside space-y-1 pl-1">
            <li>{t.rich("access.step1", { b: (c) => <span className="font-medium">{c}</span> })}</li>
            <li>{t("access.step2")}</li>
            <li>{t("access.step3")}</li>
          </ol>
        </div>
        <Button onClick={onSkip} className="w-full">
          {t("access.gotIt")}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-text-primary">{t("access.title")}</h2>
        <p className="text-sm text-text-secondary mt-1">
          {t("access.body")}
        </p>
      </div>

      <div className="bg-surface-muted rounded-lg p-3 text-xs text-text-secondary space-y-1">
        <p className="font-medium text-text-primary">{t("access.keepTitle")}</p>
        <p>{t("access.keepBody")}</p>
      </div>

      <AccessKeyForm
        submitLabel={t("access.grant")}
        cancelLabel={t("skipForNow")}
        about={[beneficiary?.name ?? "", beneficiary?.email ?? "", vault?.name ?? ""]}
        disabled={!vault}
        onSubmit={handleGrant}
        onCancel={onSkip}
      />
    </div>
  );
}

const switchSchema = z.object({
  check_in_interval_days: z.coerce.number().int().min(1).max(365),
});

function SwitchStep({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const t = useTranslations("onboarding");
  const { formatHour } = useFormat();
  const [preferredHour, setPreferredHour] = useState<string>("");
  const hourOptions = Array.from({ length: 24 }, (_, i) => ({ value: String(i), label: formatHour(i) }));

  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(switchSchema),
    defaultValues: { check_in_interval_days: 7 },
  });

  const mutation = useMutation({
    mutationFn: async (data: { check_in_interval_days: number }) => {
      const hourPayload = preferredHour !== ""
        ? { preferred_checkin_hour: Number(preferredHour) }
        : { clear_preferred_hour: true };
      await api.updateSwitch({ ...data, is_active: true, ...hourPayload });
      // Record the first check-in so the timer starts from now.
      await api.checkIn();
    },
    onSuccess: () => onNext(),
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("switch.failed"), variant: "destructive" });
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-text-primary">{t("switch.title")}</h2>
        <p className="text-sm text-text-secondary mt-1">
          {t("switch.body")}
        </p>
      </div>

      <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-4">
        <NumberInput
          label={t("switch.intervalLabel")}
          hint={t("switch.intervalHint")}
          suggestions={[1, 2, 3, 5, 7, 10, 14, 21, 30, 60, 90, 180, 365]}
          error={errors.check_in_interval_days?.message}
          {...register("check_in_interval_days")}
        />
        <div className="space-y-1">
          <label className="text-xs font-medium text-text-secondary">{t("switch.timeLabel")}</label>
          <select
            value={preferredHour}
            onChange={(e) => setPreferredHour(e.target.value)}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/50"
          >
            <option value="">{t("switch.anyTime")}</option>
            {hourOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <p className="text-xs text-text-muted">{t("switch.timeHelp")}</p>
        </div>

        <div className="bg-surface-muted rounded-lg p-3 text-xs text-text-secondary space-y-1">
          <p>{t("switch.defaultsIntro")}</p>
          <ol className="list-decimal list-inside space-y-0.5 pl-1">
            <li>{t("switch.reminder1")}</li>
            <li>{t("switch.reminder2")}</li>
            <li>{t("switch.finalWarning")}</li>
            <li>{t("switch.abortWindow")}</li>
          </ol>
          <p className="pt-1 text-text-muted">{t("switch.customize")}</p>
        </div>

        <div className="flex gap-2">
          <Button type="button" variant="ghost" className="flex-1" onClick={onSkip}>
            {t("switch.useDefaults")}
          </Button>
          <Button type="submit" className="flex-1 gap-1" loading={mutation.isPending}>
            {t("switch.activate")} <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}

function MFAStep({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const t = useTranslations("onboarding");
  const { user, accessToken, setAuth } = useAuthStore();
  const [phase, setPhase] = useState<"intro" | "setup" | "backup-codes">("intro");
  const [setupData, setSetupData] = useState<{ secret: string; otp_url: string; backup_codes: string[] } | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [code, setCode] = useState("");

  const setupMutation = useMutation({
    mutationFn: () => api.setupMFA(),
    onSuccess: async (data) => {
      setSetupData(data);
      // The secret must not leave this browser, so do not use a QR code website.
      setQrUrl(await QRCode.toDataURL(data.otp_url, { width: 200, margin: 2 }).catch(() => null));
      setPhase("setup");
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("mfa.startFailed"), variant: "destructive" });
    },
  });

  const verifyMutation = useMutation({
    mutationFn: () => api.verifyMFA({ secret: setupData!.secret, code, backup_codes: setupData!.backup_codes }),
    onSuccess: () => setPhase("backup-codes"),
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("mfa.invalidCode"), variant: "destructive" });
    },
  });

  const handleDone = () => {
    if (user) setAuth({ ...user, mfa_enabled: true }, accessToken ?? "");
    toast({ title: t("mfa.enabled"), variant: "success" });
    onNext();
  };

  if (phase === "setup" && setupData) {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-xl font-semibold text-text-primary">{t("mfa.setupTitle")}</h2>
          <p className="text-sm text-text-secondary mt-1">
            {t("mfa.setupBody")}
          </p>
        </div>
        <div className="flex flex-col items-center gap-3">
          {qrUrl && <img src={qrUrl} alt={t("mfa.qrAlt")} className="rounded-lg border border-border w-[180px] h-[180px]" />}
          <div className="text-center">
            <p className="text-xs text-text-muted mb-1">{t("mfa.manual")}</p>
            <code className="text-xs bg-surface-muted px-3 py-1.5 rounded font-mono tracking-widest">{setupData.secret}</code>
          </div>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="flex-1 px-3 py-2 text-sm rounded-md border border-border bg-surface focus:outline-none focus:ring-2 focus:ring-primary/50 font-mono tracking-widest text-center"
          />
          <Button onClick={() => verifyMutation.mutate()} loading={verifyMutation.isPending} disabled={code.length !== 6}>
            {t("mfa.verify")}
          </Button>
        </div>
        <button onClick={onSkip} className="text-xs text-text-muted hover:text-text-secondary underline underline-offset-2 block w-full text-center">
          {t("skipLater")}
        </button>
      </div>
    );
  }

  if (phase === "backup-codes" && setupData) {
    return (
      <div className="space-y-5">
        <div>
          <h2 className="text-xl font-semibold text-text-primary">{t("mfa.backupTitle")}</h2>
          <p className="text-sm text-text-secondary mt-1">
            {t("mfa.backupBody")}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-1.5 bg-surface-muted rounded-lg p-3">
          {setupData.backup_codes.map((c) => (
            <code key={c} className="text-xs font-mono text-text-primary text-center py-0.5">{c}</code>
          ))}
        </div>
        <Button onClick={handleDone} className="w-full gap-1">
          {t("mfa.backupSaved")} <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="h-14 w-14 rounded-full bg-primary-50 flex items-center justify-center mx-auto">
        <ShieldCheck className="h-7 w-7 text-primary" />
      </div>
      <div className="text-center">
        <h2 className="text-xl font-semibold text-text-primary">{t("mfa.title")}</h2>
        <p className="text-sm text-text-secondary mt-2">
          {t("mfa.body")}
        </p>
      </div>
      <div className="bg-surface-muted rounded-lg p-3 text-xs text-text-secondary space-y-1">
        <p className="font-medium text-text-primary">{t("mfa.recommend")}</p>
        <p>{t("mfa.recommendBody")}</p>
      </div>
      <Button onClick={() => setupMutation.mutate()} loading={setupMutation.isPending} className="w-full gap-1">
        {t("mfa.setUp")} <ArrowRight className="h-4 w-4" />
      </Button>
      <button onClick={onSkip} className="text-xs text-text-muted hover:text-text-secondary underline underline-offset-2 block w-full text-center">
        {t("skipLater")}
      </button>
    </div>
  );
}

function RecoveryKeyStep({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  const { data: branding } = useQuery({ queryKey: ["branding"], queryFn: () => api.getBranding(), staleTime: Infinity });
  const appName = branding?.app_name || DEFAULT_APP_NAME;
  const { user, accessToken, setAuth } = useAuthStore();
  const [phase, setPhase] = useState<"intro" | "show" | "confirm">("intro");
  const [mnemonic, setMnemonic] = useState<string>("");
  const [revealed, setRevealed] = useState(false);
  const [confirmWord, setConfirmWord] = useState("");
  const [confirmIndex, setConfirmIndex] = useState(0);

  const generate = () => {
    const m = generateRecoveryMnemonic();
    const words = m.split(" ");
    setMnemonic(m);
    setConfirmIndex(Math.floor(Math.random() * words.length));
    setRevealed(false);
    setConfirmWord("");
    setPhase("show");
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!validateRecoveryMnemonic(mnemonic)) throw new Error(t("recovery.invalid"));
      const mek = getMEK();
      if (!mek) throw new Error(t("sessionExpired"));
      const envelope = await wrapMEKWithRecoveryKey(mek, mnemonic);
      await api.setRecoveryKey(envelope);
    },
    onSuccess: () => {
      if (user) setAuth({ ...user, has_recovery_key: true }, accessToken ?? "");
      toast({ title: t("recovery.saved"), variant: "success" });
      onNext();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : (err as Error).message, variant: "destructive" });
    },
  });

  const words = mnemonic ? mnemonic.split(" ") : [];
  const expectedWord = words[confirmIndex] ?? "";
  const confirmCorrect = confirmWord.trim().toLowerCase() === expectedWord;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-text-primary">{t("recovery.title")}</h2>
        <p className="text-sm text-text-secondary mt-1">
          {t("recovery.body")}
        </p>
      </div>

      {phase === "intro" && (
        <div className="text-center space-y-4">
          <div className="h-12 w-12 rounded-full bg-primary-50 flex items-center justify-center mx-auto">
            <KeyRound className="h-6 w-6 text-primary" />
          </div>
          <p className="text-sm text-text-secondary">
            {t("recovery.intro")}
          </p>
          <Button onClick={generate} className="w-full">
            {t("recovery.generate")}
          </Button>
          <button
            className="text-xs text-text-muted hover:text-text-secondary underline underline-offset-2 block w-full"
            onClick={onSkip}
          >
            {t("skipLater")}
          </button>
        </div>
      )}

      {phase === "show" && (
        <div className="space-y-4">
          <div className="relative">
            <div
              className={cn(
                "font-mono text-xs leading-relaxed bg-surface-muted rounded-lg p-4 transition-all",
                !revealed && "blur-sm select-none"
              )}
            >
              {words.map((word, i) => (
                <span key={i} className="inline-block mr-2 mb-1">
                  <span className="text-text-muted">{i + 1}.</span> {word}
                </span>
              ))}
            </div>
            {!revealed && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Button variant="outline" size="sm" onClick={() => setRevealed(true)} className="gap-2">
                  <Eye className="h-4 w-4" /> {t("recovery.reveal")}
                </Button>
              </div>
            )}
          </div>

          {revealed && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => {
                const formatted = words
                  .map((w, i) => `${String(i + 1).padStart(2, " ")}. ${w}`)
                  .join("\n");
                navigator.clipboard.writeText(`${t("recovery.clipboardTitle", { appName })}\n\n${formatted}`);
                toast({ title: t("recovery.copied") });
              }}
            >
              <Copy className="h-3.5 w-3.5" /> {t("recovery.copyAll")}
            </Button>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="ghost" className="flex-1" onClick={onSkip}>
              {t("skipForNow")}
            </Button>
            <Button
              className="flex-1"
              disabled={!revealed}
              onClick={() => setPhase("confirm")}
            >
              {t("recovery.savedWords")}
            </Button>
          </div>
        </div>
      )}

      {phase === "confirm" && (
        <div className="space-y-4">
          <div className="bg-surface-muted rounded-lg p-3 space-y-2">
            <p className="text-xs font-medium text-text-primary">
              {t("recovery.confirmPrompt", { number: confirmIndex + 1 })}
            </p>
            <input
              type="text"
              value={confirmWord}
              onChange={(e) => setConfirmWord(e.target.value)}
              placeholder={t("recovery.wordPlaceholder", { number: confirmIndex + 1 })}
              spellCheck={false}
              autoComplete="off"
              autoFocus
              className="w-full rounded-md border border-border bg-surface text-text-primary px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex gap-2">
            <Button type="button" variant="ghost" className="flex-1" onClick={() => setPhase("show")}>
              {tc("back")}
            </Button>
            <Button
              className="flex-1 gap-1"
              disabled={!confirmCorrect}
              loading={mutation.isPending}
              onClick={() => mutation.mutate()}
            >
              {t("recovery.saveContinue")} <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function DoneStep({ onFinish }: { onFinish: () => void }) {
  const t = useTranslations("onboarding");
  return (
    <div className="text-center space-y-5">
      <div className="h-14 w-14 rounded-full bg-success-50 flex items-center justify-center mx-auto">
        <CheckCircle2 className="h-7 w-7 text-success-600" />
      </div>
      <div>
        <h2 className="text-xl font-semibold text-text-primary">{t("done.title")}</h2>
        <p className="text-sm text-text-secondary mt-2">
          {t("done.body")}
        </p>
      </div>

      <div className="space-y-2 text-left bg-surface-muted rounded-lg p-4">
        {[
          { icon: Key,   text: t("done.shareKey") },
          { icon: Bell,  text: t("done.checkIn") },
          { icon: Lock,  text: t("done.onlyOnTrigger") },
        ].map(({ icon: Icon, text }) => (
          <div key={text} className="flex items-start gap-3">
            <Icon className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
            <p className="text-xs text-text-secondary">{text}</p>
          </div>
        ))}
      </div>

      <Button onClick={onFinish} className="w-full">
        {t("goToDashboard")}
      </Button>
    </div>
  );
}
