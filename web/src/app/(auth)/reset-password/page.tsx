"use client";

import { useState, useMemo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { PublicTitle } from "@/components/public-frame";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PasswordInput, PasswordStrengthMeter } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { api, APIError } from "@/lib/api";
import { derivePasswordKeys } from "@/lib/crypto";

const makeSchema = (m: { shortSecret: string; mismatch: string }) => z.object({
  password: z.string().min(12, m.shortSecret),
  confirm: z.string(),
}).refine((d) => d.password === d.confirm, {
  message: m.mismatch,
  path: ["confirm"],
});

type Form = z.infer<ReturnType<typeof makeSchema>>;

export default function ResetPasswordPage() {
  return <Suspense><ResetPasswordForm /></Suspense>;
}

function ResetPasswordForm() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const schema = useMemo(
    () => makeSchema({ shortSecret: tc("passwordTooShort"), mismatch: t("reset.mismatch") }),
    [t, tc]
  );
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [isLoading, setIsLoading] = useState(false);

  const { register, handleSubmit, control, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
  });
  const passwordValue = useWatch({ control, name: "password", defaultValue: "" });

  if (!token) {
    return (
      <>
        <PublicTitle role="alert" title={t("reset.title")}>{t("reset.invalidLink")}</PublicTitle>
        <Button asChild size="lg" className="mt-8 w-full">
          <Link href="/forgot-password">{t("reset.requestNew")}</Link>
        </Button>
      </>
    );
  }

  const onSubmit = async (data: Form) => {
    setIsLoading(true);
    try {
      const params = await api.getResetParams(token);
      const { authKey } = await derivePasswordKeys(data.password, params.mek_salt, JSON.parse(params.argon2_params));
      await api.resetPassword(token, authKey);
      toast({ title: t("reset.done"), variant: "success" });
      router.push("/login");
    } catch (err) {
      const msg = err instanceof APIError ? err.message : tc("somethingWrong");
      toast({ title: msg, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      <PublicTitle title={t("reset.title")}>{t("reset.intro")}</PublicTitle>
      <Notice tone="warning" className="mt-6">{t("reset.warning")}</Notice>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-5" noValidate>
        <div>
          <PasswordInput
            label={t("newPassword")}
            autoComplete="new-password"
            error={errors.password?.message}
            {...register("password")}
          />
          <PasswordStrengthMeter value={passwordValue} />
        </div>
        <PasswordInput
          label={t("confirmNewPassword")}
          autoComplete="new-password"
          error={errors.confirm?.message}
          {...register("confirm")}
        />
        <Button type="submit" loading={isLoading} size="lg" className="w-full">
          {t("reset.submit")}
        </Button>
      </form>
    </>
  );
}
