"use client";

import { useState, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/store/auth";
import { Copy, Eye } from "lucide-react";
import { AccessKeyForm } from "@/components/access-key-form";
import { PublicFrame, PublicTitle, useAppName } from "@/components/public-frame";
import { Button } from "@/components/ui/button";
import { Input, NumberInput, Select } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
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
import { LanguageSelect } from "@/components/language-switcher";
import type { Language } from "@/i18n/config";
import { useFormat } from "@/i18n/use-format";

const STEP_COUNT = 8;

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
      if (!isNaN(n) && n > 0 && n < STEP_COUNT - 1) setStep(n);
    }
    setStepReady(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist step changes
  useEffect(() => {
    if (stepReady) localStorage.setItem(STEP_STORAGE_KEY, String(step));
    window.scrollTo(0, 0);
  }, [step, stepReady]);

  const [vaultId, setVaultId] = useState<string | null>(null);
  const [beneficiaryId, setBeneficiaryId] = useState<string | null>(null);

  const next = () => setStep((s) => Math.min(s + 1, STEP_COUNT - 1));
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
    <PublicFrame>
      <div className="mx-auto max-w-md">
        <div className="mb-10">
          <p id="step-label" className="text-sm font-semibold text-text-secondary">
            {t("step", { number: step + 1, total: STEP_COUNT })}
          </p>
          <div
            role="progressbar"
            aria-labelledby="step-label"
            aria-valuemin={1}
            aria-valuemax={STEP_COUNT}
            aria-valuenow={step + 1}
            className="mt-2 flex gap-1"
          >
            {Array.from({ length: STEP_COUNT }, (_, i) => (
              <span key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors duration-300", i <= step ? "bg-primary" : "bg-border")} />
            ))}
          </div>
        </div>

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

        {step > 0 && step < STEP_COUNT - 1 && (
          <p className="mt-10 border-t border-border pt-6 text-center">
            <button type="button" className="py-1.5 text-sm font-semibold text-text-secondary hover:text-text-primary hover:underline" onClick={skip}>
              {t("skipSetup")}
            </button>
          </p>
        )}
      </div>
    </PublicFrame>
  );
}

// ---- Step components ----

function StepActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2 pt-1">{children}</div>;
}

function StepList({ items }: { items: string[] }) {
  return (
    <ol className="space-y-3 border-y border-border py-5">
      {items.map((text, i) => (
        <li key={text} className="flex gap-3 text-base text-text-primary">
          <span className="w-5 flex-shrink-0 text-right font-bold tabular-nums text-primary" aria-hidden>{i + 1}</span>
          <span>{text}</span>
        </li>
      ))}
    </ol>
  );
}

function WelcomeStep({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const t = useTranslations("onboarding");
  return (
    <div className="space-y-8">
      <PublicTitle title={t("welcome.title")}>{t("welcome.body")}</PublicTitle>
      <StepList items={[t("welcome.vaults"), t("welcome.beneficiaries"), t("welcome.access"), t("welcome.schedule")]} />
      <Button size="lg" onClick={onNext} className="w-full">{t("welcome.start")}</Button>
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
    <div className="space-y-8">
      <PublicTitle title={t("vault.title")}>{t("vault.body")}</PublicTitle>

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
        <StepActions>
          <Button type="submit" size="lg" loading={mutation.isPending}>{t("vault.create")}</Button>
          <Button type="button" variant="ghost" className="h-11" onClick={onSkip}>{t("skipForNow")}</Button>
        </StepActions>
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
    <div className="space-y-8">
      <PublicTitle title={t("beneficiary.title")}>{t("beneficiary.body")}</PublicTitle>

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
        <StepActions>
          <Button type="submit" size="lg" loading={mutation.isPending}>{t("beneficiary.send")}</Button>
          <Button type="button" variant="ghost" className="h-11" onClick={onSkip}>{t("skipForNow")}</Button>
        </StepActions>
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
      <div className="space-y-8">
        <PublicTitle title={t("access.title")}>
          {t.rich("access.skippedBody", { b: (c) => <span className="font-semibold text-text-primary">{c}</span> })}
        </PublicTitle>
        <div className="text-base text-text-primary">
          <p className="font-semibold">{t("access.howTitle")}</p>
          <ol className="mt-2 list-decimal space-y-2 pl-6 marker:font-bold marker:text-primary">
            <li>{t.rich("access.step1", { b: (c) => <span className="font-semibold">{c}</span> })}</li>
            <li>{t("access.step2")}</li>
            <li>{t("access.step3")}</li>
          </ol>
        </div>
        <Button size="lg" onClick={onSkip} className="w-full">{t("access.gotIt")}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <PublicTitle title={t("access.title")}>{t("access.body")}</PublicTitle>

      <Notice title={t("access.keepTitle")}>{t("access.keepBody")}</Notice>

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

const defaultReminders = { reminder2_hours_before: 12, final_warning_hours_before: 2 };

/** 48 hours, or less for a short interval. The first reminder must come after the check-in. */
const defaultFirstReminder = (intervalDays: number) => (intervalDays >= 1 ? Math.min(48, intervalDays * 18) : 48);

const switchSchema = z.object({
  check_in_interval_days: z.coerce.number().int().min(1).max(365),
});

function SwitchStep({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const t = useTranslations("onboarding");
  const { formatHour, formatHours } = useFormat();
  const [preferredHour, setPreferredHour] = useState<string>("");
  const hourOptions = Array.from({ length: 24 }, (_, i) => ({ value: String(i), label: formatHour(i) }));

  const { register, handleSubmit, watch, formState: { errors } } = useForm({
    resolver: zodResolver(switchSchema),
    defaultValues: { check_in_interval_days: 7 },
  });

  const mutation = useMutation({
    mutationFn: async (data: { check_in_interval_days: number }) => {
      const hourPayload = preferredHour !== ""
        ? { preferred_checkin_hour: Number(preferredHour) }
        : { clear_preferred_hour: true };
      await api.updateSwitch({
        ...data,
        ...defaultReminders,
        reminder1_hours_before: defaultFirstReminder(data.check_in_interval_days),
        is_active: true,
        ...hourPayload,
      });
      // Record the first check-in so the timer starts from now.
      await api.checkIn();
    },
    onSuccess: () => onNext(),
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("switch.failed"), variant: "destructive" });
    },
  });

  return (
    <div className="space-y-8">
      <PublicTitle title={t("switch.title")}>{t("switch.body")}</PublicTitle>

      <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-4">
        <NumberInput
          label={t("switch.intervalLabel")}
          hint={t("switch.intervalHint")}
          suggestions={[1, 2, 3, 5, 7, 10, 14, 21, 30, 60, 90, 180, 365]}
          error={errors.check_in_interval_days?.message}
          {...register("check_in_interval_days")}
        />
        <Select
          label={t("switch.timeLabel")}
          hint={t("switch.timeHelp")}
          value={preferredHour}
          onChange={(e) => setPreferredHour(e.target.value)}
        >
          <option value="">{t("switch.anyTime")}</option>
          {hourOptions.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </Select>

        <div className="border-t border-border pt-5 text-sm text-text-secondary">
          <p className="font-semibold text-text-primary">{t("switch.defaultsIntro")}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-6 marker:font-bold marker:text-primary">
            <li>{t("switch.reminder1", { time: formatHours(defaultFirstReminder(Number(watch("check_in_interval_days")))) })}</li>
            <li>{t("switch.reminder2")}</li>
            <li>{t("switch.finalWarning")}</li>
            <li>{t("switch.abortWindow")}</li>
          </ol>
          <p className="mt-3">{t("switch.customize")}</p>
        </div>

        <StepActions>
          <Button type="submit" size="lg" loading={mutation.isPending}>{t("switch.activate")}</Button>
          <Button type="button" variant="ghost" className="h-11" onClick={onSkip}>{t("switch.useDefaults")}</Button>
        </StepActions>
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
      <div className="space-y-6">
        <PublicTitle title={t("mfa.setupTitle")}>{t("mfa.setupBody")}</PublicTitle>
        {qrUrl && <img src={qrUrl} alt={t("mfa.qrAlt")} className="h-48 w-48 rounded-lg border border-border" />}
        <div className="text-sm">
          <p className="text-text-secondary">{t("mfa.manual")}</p>
          <code className="mt-1 block break-all font-mono text-base tracking-wider text-text-primary">{setupData.secret}</code>
        </div>
        <Input
          label={t("mfa.codeLabel")}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          className="font-mono tracking-widest"
        />
        <StepActions>
          <Button size="lg" onClick={() => verifyMutation.mutate()} loading={verifyMutation.isPending} disabled={code.length !== 6}>
            {t("mfa.verify")}
          </Button>
          <Button variant="ghost" className="h-auto min-h-11 whitespace-normal" onClick={onSkip}>{t("skipLater")}</Button>
        </StepActions>
      </div>
    );
  }

  if (phase === "backup-codes" && setupData) {
    return (
      <div className="space-y-6">
        <PublicTitle title={t("mfa.backupTitle")}>{t("mfa.backupBody")}</PublicTitle>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg border border-border bg-surface px-5 py-4">
          {setupData.backup_codes.map((c) => (
            <code key={c} className="font-mono text-base text-text-primary">{c}</code>
          ))}
        </div>
        <Button size="lg" onClick={handleDone} className="w-full">{t("mfa.backupSaved")}</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PublicTitle title={t("mfa.title")}>{t("mfa.body")}</PublicTitle>
      <Notice title={t("mfa.recommend")}>{t("mfa.recommendBody")}</Notice>
      <StepActions>
        <Button size="lg" onClick={() => setupMutation.mutate()} loading={setupMutation.isPending}>{t("mfa.setUp")}</Button>
        <Button variant="ghost" className="h-auto min-h-11 whitespace-normal" onClick={onSkip}>{t("skipLater")}</Button>
      </StepActions>
    </div>
  );
}

function RecoveryKeyStep({ onNext, onSkip }: { onNext: () => void; onSkip: () => void }) {
  const t = useTranslations("onboarding");
  const tc = useTranslations("common");
  const { appName } = useAppName();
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
    <div className="space-y-8">
      <PublicTitle title={t("recovery.title")}>{t("recovery.body")}</PublicTitle>

      {phase === "intro" && (
        <>
          <p className="text-base text-text-secondary">{t("recovery.intro")}</p>
          <StepActions>
            <Button size="lg" onClick={generate}>{t("recovery.generate")}</Button>
            <Button variant="ghost" className="h-auto min-h-11 whitespace-normal" onClick={onSkip}>{t("skipLater")}</Button>
          </StepActions>
        </>
      )}

      {phase === "show" && (
        <div className="space-y-4">
          <div className="relative">
            <div
              className={cn(
                "grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-border bg-surface px-4 py-4 font-mono text-base sm:grid-cols-3",
                !revealed && "select-none blur-sm"
              )}
            >
              {words.map((word, i) => (
                <span key={i} className="flex gap-2">
                  <span className="w-6 text-right tabular-nums text-text-muted">{i + 1}.</span> {word}
                </span>
              ))}
            </div>
            {!revealed && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Button variant="outline" onClick={() => setRevealed(true)}>
                  <Eye className="h-4 w-4" aria-hidden /> {t("recovery.reveal")}
                </Button>
              </div>
            )}
          </div>

          {revealed && (
            <Button
              variant="outline"
              onClick={() => {
                const formatted = words
                  .map((w, i) => `${String(i + 1).padStart(2, " ")}. ${w}`)
                  .join("\n");
                navigator.clipboard.writeText(`${t("recovery.clipboardTitle", { appName })}\n\n${formatted}`);
                toast({ title: t("recovery.copied") });
              }}
            >
              <Copy className="h-4 w-4" aria-hidden /> {t("recovery.copyAll")}
            </Button>
          )}

          <StepActions>
            <Button size="lg" disabled={!revealed} onClick={() => setPhase("confirm")}>
              {t("recovery.savedWords")}
            </Button>
            <Button type="button" variant="ghost" className="h-11" onClick={onSkip}>{t("skipForNow")}</Button>
          </StepActions>
        </div>
      )}

      {phase === "confirm" && (
        <div className="space-y-4">
          <Input
            label={t("recovery.confirmPrompt", { number: confirmIndex + 1 })}
            type="text"
            value={confirmWord}
            onChange={(e) => setConfirmWord(e.target.value)}
            placeholder={t("recovery.wordPlaceholder", { number: confirmIndex + 1 })}
            spellCheck={false}
            autoComplete="off"
            autoFocus
            className="font-mono"
          />
          <StepActions>
            <Button size="lg" disabled={!confirmCorrect} loading={mutation.isPending} onClick={() => mutation.mutate()}>
              {t("recovery.saveContinue")}
            </Button>
            <Button type="button" variant="ghost" className="h-11" onClick={() => setPhase("show")}>{tc("back")}</Button>
          </StepActions>
        </div>
      )}
    </div>
  );
}

function DoneStep({ onFinish }: { onFinish: () => void }) {
  const t = useTranslations("onboarding");
  return (
    <div className="space-y-8">
      <PublicTitle title={t("done.title")}>{t("done.body")}</PublicTitle>
      <ul className="list-disc space-y-3 border-y border-border py-5 pl-5 text-base text-text-primary marker:text-primary">
        <li>{t("done.shareKey")}</li>
        <li>{t("done.checkIn")}</li>
        <li>{t("done.onlyOnTrigger")}</li>
      </ul>
      <Button size="lg" onClick={onFinish} className="w-full">{t("goToDashboard")}</Button>
    </div>
  );
}
