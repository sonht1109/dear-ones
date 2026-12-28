"use client";

import { useState, useMemo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { PasswordInput, PasswordStrengthMeter } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { api, APIError } from "@/lib/api";
import { derivePasswordKeys } from "@/lib/crypto";
import { AlertTriangle } from "lucide-react";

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
      <div className="text-center space-y-4">
        <p className="text-sm text-text-secondary">
          {t("reset.invalidLink")}
        </p>
        <Link href="/forgot-password" className="text-sm text-primary hover:underline block">
          {t("reset.requestNew")}
        </Link>
      </div>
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
      <h1 className="text-xl font-semibold text-text-primary mb-1">{t("reset.title")}</h1>
      <p className="text-sm text-text-secondary mb-4">
        {t("reset.intro")}
      </p>

      <div className="flex items-start gap-2.5 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-3 mb-5">
        <AlertTriangle className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />
        <p className="text-xs text-amber-800 leading-relaxed">
          {t("reset.warning")}
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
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
        <Button type="submit" loading={isLoading} className="w-full mt-1">
          {t("reset.submit")}
        </Button>
      </form>
    </>
  );
}
