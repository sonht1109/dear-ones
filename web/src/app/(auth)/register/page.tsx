"use client";

import { useState, useMemo, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input, PasswordInput, PasswordStrengthMeter } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { api, APIError } from "@/lib/api";
import {
  generateMEKSalt,
  generateMEK,
  derivePasswordKeys,
  wrapMEK,
  storeMEK,
  storeCryptoSession,
} from "@/lib/crypto";
import { useAuthStore } from "@/store/auth";

const makeSchema = (m: { noName: string; badEmail: string; shortSecret: string }) => z.object({
  display_name: z.string().min(1, m.noName).max(100),
  email: z.string().email(m.badEmail),
  password: z
    .string()
    .min(12, m.shortSecret),
  invite_code: z.string().optional(),
});

type RegisterFields = z.infer<ReturnType<typeof makeSchema>>;

export default function RegisterPage() {
  return <Suspense><RegisterForm /></Suspense>;
}

function RegisterForm() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const language = useLocale();
  const schema = useMemo(
    () => makeSchema({ noName: t("register.nameRequired"), badEmail: tc("invalidEmail"), shortSecret: tc("passwordTooShort") }),
    [t, tc]
  );
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setAuth } = useAuthStore();
  const [isLoading, setIsLoading] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<RegisterFields>({
    resolver: zodResolver(schema),
    defaultValues: { invite_code: searchParams.get("code") ?? "" },
  });

  const passwordValue = useWatch({ control, name: "password", defaultValue: "" });

  const onSubmit = async (data: RegisterFields) => {
    setIsLoading(true);
    try {
      // 1. Generate crypto material client-side before contacting the server
      const mekSalt = await generateMEKSalt();
      const mek = await generateMEK();
      const { kek, authKey } = await derivePasswordKeys(data.password, mekSalt);
      const mekEnvelope = await wrapMEK(mek, kek);

      // 2. Register — server stores mek_salt and mek_envelope, returns them back for confirmation
      const result = await api.register({
        email: data.email,
        display_name: data.display_name,
        auth_key: authKey,
        invite_code: data.invite_code,
        mek_salt: mekSalt,
        mek_envelope: mekEnvelope,
        language,
      });

      // 3. Store MEK and crypto session in sessionStorage
      storeMEK(mek);
      storeCryptoSession(result.mek_envelope, result.mek_salt, result.argon2_params);

      setAuth(result.user, result.access_token);
      router.push("/onboarding");
    } catch (err) {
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

  return (
    <>
      <h1 className="text-xl font-semibold text-text-primary mb-1">
        {t("register.title")}
      </h1>
      <p className="text-sm text-text-secondary mb-6">
        {t("register.subtitle")}
      </p>

      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
        <Input
          label={t("yourName")}
          type="text"
          autoComplete="name"
          placeholder={t("namePlaceholder")}
          error={errors.display_name?.message}
          {...register("display_name")}
        />
        <Input
          label={tc("emailAddress")}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <div>
          <PasswordInput
            label={tc("password")}
            autoComplete="new-password"
            hint={t("passwordHint")}
            error={errors.password?.message}
            {...register("password")}
          />
          <PasswordStrengthMeter value={passwordValue} />
        </div>
        <Input
          label={t("register.inviteCode")}
          type="text"
          placeholder={tc("optional")}
          error={errors.invite_code?.message}
          {...register("invite_code")}
        />

        <Button type="submit" loading={isLoading} className="w-full mt-2">
          {t("register.submit")}
        </Button>
      </form>

      <p className="mt-4 text-center text-xs text-text-muted leading-relaxed">
        {t("register.disclaimer")}
      </p>

      <p className="mt-4 text-center text-sm text-text-secondary">
        {t.rich("register.haveAccount", {
          link: (c) => <Link href="/login" className="text-primary font-medium hover:underline">{c}</Link>,
        })}
      </p>
    </>
  );
}
