"use client";

import { useState, useMemo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { CheckCircle2, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, PasswordInput, PasswordStrengthMeter } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { api, APIError } from "@/lib/api";
import {
  validateRecoveryMnemonic,
  unwrapMEKWithRecoveryKey,
  derivePasswordKeys,
  wrapMEK,
} from "@/lib/crypto";
import type { Argon2Params } from "@/types";

export default function RecoverPage() {
  return <Suspense><RecoverFlow /></Suspense>;
}

function RecoverFlow() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  if (token) {
    return <SetNewPassword token={token} />;
  }
  return <RequestRecovery />;
}

// ─── Step 1: Enter email to receive recovery link ────────────────────────────

const makeRequestSchema = (badEmail: string) => z.object({
  email: z.string().email(badEmail),
});

type RequestForm = z.infer<ReturnType<typeof makeRequestSchema>>;

function RequestRecovery() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const schema = useMemo(() => makeRequestSchema(tc("invalidEmail")), [tc]);
  const [sent, setSent] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const { register, handleSubmit, formState: { errors } } = useForm<RequestForm>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (data: RequestForm) => {
    setIsLoading(true);
    try {
      await api.recoverStart(data.email);
    } finally {
      setSent(true);
      setIsLoading(false);
    }
  };

  if (sent) {
    return (
      <div className="text-center space-y-4">
        <div className="h-12 w-12 rounded-full bg-success-50 flex items-center justify-center mx-auto">
          <CheckCircle2 className="h-6 w-6 text-success-700" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-text-primary">{t("checkEmail")}</h1>
          <p className="text-sm text-text-secondary mt-2">
            {t("recover.sentText")}
          </p>
        </div>
        <Link href="/login" className="text-sm text-primary hover:underline block">
          {tc("backToSignIn")}
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2 mb-1">
        <KeyRound className="h-5 w-5 text-primary" />
        <h1 className="text-xl font-semibold text-text-primary">{t("recover.title")}</h1>
      </div>
      <p className="text-sm text-text-secondary mb-6">
        {t("recover.intro")}
      </p>

      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
        <Input
          label={tc("emailAddress")}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <Button type="submit" loading={isLoading} className="w-full">
          {t("recover.send")}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-text-secondary">
        <Link href="/forgot-password" className="text-primary font-medium hover:underline">
          {t("recover.backToReset")}
        </Link>
      </p>
    </>
  );
}

// ─── Step 2: Enter recovery mnemonic + new password ──────────────────────────

const makeNewSchema = (m: { noKey: string; shortSecret: string; noConfirm: string; mismatch: string }) => z.object({
  mnemonic: z.string().min(1, m.noKey),
  password: z.string().min(12, m.shortSecret),
  password_confirm: z.string().min(1, m.noConfirm),
}).refine((d) => d.password === d.password_confirm, {
  message: m.mismatch,
  path: ["password_confirm"],
});

type NewPasswordForm = z.infer<ReturnType<typeof makeNewSchema>>;

function SetNewPassword({ token }: { token: string }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const schema = useMemo(
    () =>
      makeNewSchema({
        noKey: t("recover.keyRequired"),
        shortSecret: tc("passwordTooShort"),
        noConfirm: t("recover.confirmRequired"),
        mismatch: tc("passwordsDiffer"),
      }),
    [t, tc]
  );
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [done, setDone] = useState(false);

  const { register, handleSubmit, watch, formState: { errors } } = useForm<NewPasswordForm>({
    resolver: zodResolver(schema),
  });

  const passwordValue = watch("password", "");

  const onSubmit = async (data: NewPasswordForm) => {
    const mnemonic = data.mnemonic.trim().toLowerCase();

    if (!validateRecoveryMnemonic(mnemonic)) {
      toast({ title: t("recover.invalidKey"), variant: "destructive" });
      return;
    }

    setIsLoading(true);
    try {
      // 1. Fetch the recovery_key_envelope and crypto params for this token
      const { mek_salt, argon2_params, recovery_key_envelope } = await api.recoverValidate(token);

      // 2. Unwrap MEK using the recovery key mnemonic
      const mek = await unwrapMEKWithRecoveryKey(recovery_key_envelope, mnemonic);

      // 3. Derive new KEK from the new password, re-wrap the MEK
      const params: Argon2Params = JSON.parse(argon2_params);
      const newKeys = await derivePasswordKeys(data.password, mek_salt, params);
      const newMEKEnvelope = await wrapMEK(mek, newKeys.kek);

      // 4. Submit new password + re-wrapped MEK envelope to server
      await api.recoverComplete(token, newKeys.authKey, newMEKEnvelope);

      setDone(true);
    } catch (err) {
      if (err instanceof APIError) {
        toast({ title: err.message, variant: "destructive" });
      } else {
        toast({
          title: t("recover.failed"),
          variant: "destructive",
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  if (done) {
    return (
      <div className="text-center space-y-4">
        <div className="h-12 w-12 rounded-full bg-success-50 flex items-center justify-center mx-auto">
          <CheckCircle2 className="h-6 w-6 text-success-700" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-text-primary">{t("recover.doneTitle")}</h1>
          <p className="text-sm text-text-secondary mt-2">
            {t("recover.doneText")}
          </p>
        </div>
        <Button className="w-full" onClick={() => router.push("/login")}>
          {tc("signIn")}
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2 mb-1">
        <KeyRound className="h-5 w-5 text-primary" />
        <h1 className="text-xl font-semibold text-text-primary">{t("recover.enterTitle")}</h1>
      </div>
      <p className="text-sm text-text-secondary mb-6">
        {t("recover.enterIntro")}
      </p>

      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
        <div>
          <label className="block text-sm font-medium text-text-primary mb-1">
            {t("recover.keyLabel")}
          </label>
          <textarea
            className="w-full rounded-md border border-border bg-surface text-text-primary px-3 py-2 text-sm font-mono
                       focus:outline-none focus:ring-2 focus:ring-ring resize-none"
            rows={4}
            placeholder={t("recover.keyPlaceholder")}
            spellCheck={false}
            autoComplete="off"
            {...register("mnemonic")}
          />
          {errors.mnemonic && (
            <p className="mt-1 text-xs text-destructive">{errors.mnemonic.message}</p>
          )}
        </div>

        <div>
          <PasswordInput
            label={t("newPassword")}
            autoComplete="new-password"
            hint={t("passwordHint")}
            error={errors.password?.message}
            {...register("password")}
          />
          <PasswordStrengthMeter value={passwordValue} />
        </div>

        <PasswordInput
          label={t("confirmNewPassword")}
          autoComplete="new-password"
          error={errors.password_confirm?.message}
          {...register("password_confirm")}
        />

        <Button type="submit" loading={isLoading} className="w-full mt-2">
          {t("recover.submit")}
        </Button>
      </form>
    </>
  );
}
