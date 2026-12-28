"use client";

import { useState, useMemo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { PublicTitle } from "@/components/public-frame";
import { Button } from "@/components/ui/button";
import { Input, PasswordInput, PasswordStrengthMeter, Textarea } from "@/components/ui/input";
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
      <>
        <PublicTitle role="status" title={t("checkEmail")}>{t("recover.sentText")}</PublicTitle>
        <Button asChild variant="outline" className="mt-8 h-11 w-full">
          <Link href="/login">{tc("backToSignIn")}</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <PublicTitle title={t("recover.title")}>{t("recover.intro")}</PublicTitle>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-5" noValidate>
        <Input
          label={tc("emailAddress")}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <Button type="submit" size="lg" loading={isLoading} className="w-full">
          {t("recover.send")}
        </Button>
      </form>

      <p className="mt-10 border-t border-border pt-8 text-base">
        <Link href="/forgot-password" className="font-semibold text-primary hover:underline">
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
      <>
        <PublicTitle role="status" title={t("recover.doneTitle")}>{t("recover.doneText")}</PublicTitle>
        <Button size="lg" className="mt-8 w-full" onClick={() => router.push("/login")}>
          {tc("signIn")}
        </Button>
      </>
    );
  }

  return (
    <>
      <PublicTitle title={t("recover.enterTitle")}>{t("recover.enterIntro")}</PublicTitle>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-5" noValidate>
        <Textarea
          label={t("recover.keyLabel")}
          className="font-mono"
          rows={4}
          placeholder={t("recover.keyPlaceholder")}
          spellCheck={false}
          autoComplete="off"
          error={errors.mnemonic?.message}
          {...register("mnemonic")}
        />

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

        <Button type="submit" size="lg" loading={isLoading} className="w-full">
          {t("recover.submit")}
        </Button>
      </form>
    </>
  );
}
