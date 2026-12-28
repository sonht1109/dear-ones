"use client";

import { useState, useEffect, useCallback, useMemo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { startAuthentication } from "@simplewebauthn/browser";
import { PublicTitle } from "@/components/public-frame";
import { Button } from "@/components/ui/button";
import { Input, PasswordInput, Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { toast } from "@/components/ui/toaster";
import { api, APIError } from "@/lib/api";
import {
  derivePasswordKeys,
  type PasswordKeys,
  unwrapMEK,
  storeMEK,
  storeCryptoSession,
} from "@/lib/crypto";
import type { Argon2Params, AuthResponse } from "@/types";
import { safeReturnPath } from "@/lib/utils";
import { useAuthStore } from "@/store/auth";

const makeSchema = (m: { badEmail: string; noSecret: string }) => z.object({
  email: z.string().email(m.badEmail),
  password: z.string().min(1, m.noSecret),
  mfa_code: z.string().optional(),
});

type LoginForm = z.infer<ReturnType<typeof makeSchema>>;

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}

type LoginStep = "credentials" | "passkey" | "totp";

function LoginForm() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const schema = useMemo(
    () => makeSchema({ badEmail: tc("invalidEmail"), noSecret: t("login.passwordRequired") }),
    [t, tc]
  );
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setAuth } = useAuthStore();
  const [step, setStep] = useState<LoginStep>("credentials");
  // mfaRequired kept as alias for step === "totp" to minimise diff below
  const mfaRequired = step === "totp";
  const [isLoading, setIsLoading] = useState(false);
  const [passkeyChallenge, setPasskeyChallenge] = useState<{
    id: string;
    options: Record<string, unknown>;
  } | null>(null);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [savedEmail, setSavedEmail] = useState("");
  const [savedKeys, setSavedKeys] = useState<PasswordKeys | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resendSent, setResendSent] = useState(false);
  const [showAccessRequest, setShowAccessRequest] = useState(false);
  const [accessReqName, setAccessReqName] = useState("");
  const [accessReqEmail, setAccessReqEmail] = useState("");
  const [accessReqMessage, setAccessReqMessage] = useState("");
  const [accessReqSent, setAccessReqSent] = useState(false);
  const [accessReqLoading, setAccessReqLoading] = useState(false);

  const { data: branding } = useQuery({
    queryKey: ["branding"],
    queryFn: () => api.getBranding(),
    staleTime: Infinity,
  });
  const regMode = branding?.registration_mode ?? "invite";

  const justVerified = searchParams.get("verified") === "true";

  // Prevent mobile browsers from auto-focusing the first input on navigation
  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, []);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<LoginForm>({
    resolver: zodResolver(schema),
  });

  const completeLogin = useCallback(async (result: AuthResponse, keys: PasswordKeys) => {
    let mek: Uint8Array;
    try {
      mek = await unwrapMEK(result.mek_envelope, keys.kek);
    } catch {
      throw new Error(t("login.wrongPassword"));
    }
    storeMEK(mek);
    storeCryptoSession(result.mek_envelope, result.mek_salt, result.argon2_params);
    setAuth(result.user, result.access_token);
    router.push(safeReturnPath(searchParams.get("return"), "/dashboard"));
  }, [router, searchParams, setAuth, t]);

  const onSubmit = async (data: LoginForm) => {
    setIsLoading(true);
    let keys: PasswordKeys | null = null;
    try {
      // TOTP path: user already sees the code input
      if (step === "totp" && savedKeys) {
        const result = await api.login({
          email: savedEmail,
          auth_key: savedKeys.authKey,
          mfa_code: data.mfa_code,
        });
        await completeLogin(result, savedKeys);
        return;
      }

      // Credentials path: try login, then check for passkeys if MFA is required
      const params = await api.getLoginParams(data.email);
      keys = await derivePasswordKeys(data.password, params.mek_salt, JSON.parse(params.argon2_params));
      const result = await api.login({
        email: data.email,
        auth_key: keys.authKey,
      });
      await completeLogin(result, keys);
    } catch (err) {
      if (err instanceof APIError) {
        if (err.code === "mfa_required" && keys) {
          // Try passkey begin — falls back to TOTP on any error
          setSavedEmail(data.email);
          setSavedKeys(keys);
          try {
            const begun = await api.passkeyBeginAuthentication({
              email: data.email,
              auth_key: keys.authKey,
            });
            setPasskeyChallenge({ id: begun.challenge_id, options: begun.assertion_options.publicKey });
            setStep("passkey");
          } catch {
            setStep("totp");
          }
          return;
        }
        if (err.code === "email_not_verified") {
          setUnverifiedEmail(data.email);
          return;
        }
      }
      const msg = err instanceof APIError
        ? err.message
        : err instanceof Error
        ? err.message
        : tc("somethingWrong");
      toast({ title: msg, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasskeyAssert = async () => {
    if (!passkeyChallenge || !savedKeys) return;
    setPasskeyLoading(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const assertion = await startAuthentication({ optionsJSON: passkeyChallenge.options as any });
      const result = await api.passkeyFinishAuthentication(passkeyChallenge.id, assertion as unknown as Record<string, unknown>);
      await completeLogin(result, savedKeys);
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        // User cancelled — stay on passkey step
        return;
      }
      const msg = err instanceof APIError ? err.message : t("login.passkeyFailed");
      toast({ title: msg, variant: "destructive" });
    } finally {
      setPasskeyLoading(false);
    }
  };

  const handleAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccessReqLoading(true);
    try {
      await api.submitAccessRequest(accessReqName, accessReqEmail, accessReqMessage);
      setAccessReqSent(true);
    } catch {
      toast({ title: t("login.requestFailed"), variant: "destructive" });
    } finally {
      setAccessReqLoading(false);
    }
  };

  const handleResend = async () => {
    if (!unverifiedEmail) return;
    try {
      await api.resendVerification(unverifiedEmail);
      setResendSent(true);
    } catch {
      toast({ title: t("login.resendFailed"), variant: "destructive" });
    }
  };

  if (unverifiedEmail) {
    return (
      <>
        <PublicTitle role="alert" title={t("login.notVerifiedTitle")}>{t("login.notVerifiedText")}</PublicTitle>
        <div className="mt-8 space-y-3">
          {resendSent ? (
            <Notice tone="success" role="status">
              <p className="[overflow-wrap:anywhere]">
                {t.rich("login.resent", { email: unverifiedEmail, b: (c) => <strong>{c}</strong> })}
              </p>
            </Notice>
          ) : (
            <Button size="lg" className="w-full" onClick={handleResend}>
              {t("login.resend")}
            </Button>
          )}
          <Button variant="ghost" className="h-11 w-full" onClick={() => setUnverifiedEmail(null)}>
            {tc("backToSignIn")}
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      {justVerified && (
        <Notice tone="success" className="mb-8">{t("login.verified")}</Notice>
      )}
      {searchParams.get("reason") === "inactivity" && (
        <Notice className="mb-8">{t("login.inactivity")}</Notice>
      )}

      <PublicTitle title={step === "passkey" ? t("login.passkeyTitle") : mfaRequired ? t("login.mfaTitle") : t("login.title")}>
        {step === "passkey" ? t("login.passkeyText") : mfaRequired ? t("login.mfaSubtitle") : t("login.subtitle")}
      </PublicTitle>

      {step === "passkey" ? (
        <div className="mt-8 space-y-3">
          <Button size="lg" onClick={handlePasskeyAssert} loading={passkeyLoading} className="w-full">
            {t("login.usePasskey")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-11 w-full"
            onClick={() => { setStep("totp"); setPasskeyChallenge(null); }}
          >
            {t("login.useCode")}
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-5" noValidate>
          {!mfaRequired ? (
            <>
              <Input
                label={tc("emailAddress")}
                type="email"
                autoComplete="email"
                error={errors.email?.message}
                {...register("email")}
              />
              <PasswordInput
                label={tc("password")}
                autoComplete="current-password"
                error={errors.password?.message}
                {...register("password")}
              />
              <Link href="/forgot-password" className="inline-block py-1 text-sm font-semibold text-primary hover:underline">
                {t("login.forgot")}
              </Link>
            </>
          ) : (
            <Input
              label={t("login.code")}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              maxLength={6}
              error={errors.mfa_code?.message}
              {...register("mfa_code")}
            />
          )}

          <Button type="submit" size="lg" loading={isLoading} className="w-full">
            {mfaRequired ? t("login.verify") : tc("signIn")}
          </Button>
        </form>
      )}

      {step === "credentials" && (
        <div className="mt-10 space-y-8 border-t border-border pt-8">
          {regMode !== "closed" && (
            <>
              {regMode === "open" ? (
                <p className="text-base text-text-secondary">
                  {t.rich("login.noAccountOpen", {
                    link: (c) => (
                      <Link href="/register" className="font-semibold text-primary hover:underline">{c}</Link>
                    ),
                  })}
                </p>
              ) : (
                /* invite mode */
                <div>
                  {!showAccessRequest ? (
                    <p className="text-base text-text-secondary">
                      {t.rich("login.noAccountInvite", {
                        action: (c) => (
                          <button
                            type="button"
                            className="font-semibold text-primary hover:underline"
                            onClick={() => setShowAccessRequest(true)}
                          >
                            {c}
                          </button>
                        ),
                      })}
                    </p>
                  ) : accessReqSent ? (
                    <Notice tone="success" role="status" title={t("login.requestSent")}>
                      <p>{t("login.requestSentText")}</p>
                    </Notice>
                  ) : (
                    <form onSubmit={handleAccessRequest} className="space-y-5">
                      <p className="text-base text-text-secondary">{t("login.requestIntro")}</p>
                      <Input
                        label={t("yourName")}
                        value={accessReqName}
                        onChange={(e) => setAccessReqName(e.target.value)}
                        placeholder={t("namePlaceholder")}
                        required
                      />
                      <Input
                        label={t("login.yourEmail")}
                        type="email"
                        value={accessReqEmail}
                        onChange={(e) => setAccessReqEmail(e.target.value)}
                        placeholder={t("login.emailPlaceholder")}
                        required
                      />
                      <Textarea
                        label={t("login.message")}
                        value={accessReqMessage}
                        onChange={(e) => setAccessReqMessage(e.target.value)}
                        placeholder={t("login.messagePlaceholder")}
                      />
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setShowAccessRequest(false)}>
                          {tc("cancel")}
                        </Button>
                        <Button type="submit" className="h-11 flex-1" loading={accessReqLoading}>
                          {t("login.sendRequest")}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-base text-text-secondary">{t("login.isBeneficiary")}</p>
            <Button asChild variant="outline" className="h-11">
              <Link href="/access">{t("login.checkAccess")}</Link>
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
