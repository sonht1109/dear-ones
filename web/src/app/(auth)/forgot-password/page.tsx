"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { PublicTitle } from "@/components/public-frame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, APIError } from "@/lib/api";

const makeSchema = (badEmail: string) => z.object({
  email: z.string().email(badEmail),
});

type Form = z.infer<ReturnType<typeof makeSchema>>;

export default function ForgotPasswordPage() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const schema = useMemo(() => makeSchema(tc("invalidEmail")), [tc]);
  const [sent, setSent] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const { register, handleSubmit, formState: { errors } } = useForm<Form>({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (data: Form) => {
    setIsLoading(true);
    try {
      await api.forgotPassword(data.email);
      setSent(true);
    } catch (err) {
      // Always show success to prevent email enumeration
      setSent(true);
    } finally {
      setIsLoading(false);
    }
  };

  if (sent) {
    return (
      <>
        <PublicTitle role="status" title={t("checkEmail")}>{t("forgot.sentText")}</PublicTitle>
        <Button asChild variant="outline" className="mt-8 h-11 w-full">
          <Link href="/login">{tc("backToSignIn")}</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <PublicTitle title={t("forgot.title")}>{t("forgot.intro")}</PublicTitle>

      <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-5" noValidate>
        <Input
          label={tc("emailAddress")}
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <Button type="submit" size="lg" loading={isLoading} className="w-full">
          {t("forgot.send")}
        </Button>
      </form>

      <div className="mt-10 space-y-5 border-t border-border pt-8 text-base text-text-secondary">
        <p>
          {t("forgot.haveKey")}{" "}
          <Link href="/recover" className="font-semibold text-primary hover:underline">{t("forgot.recover")}</Link>
        </p>
        <p>
          {t.rich("forgot.remember", {
            link: (c) => <Link href="/login" className="font-semibold text-primary hover:underline">{c}</Link>,
          })}
        </p>
      </div>
    </>
  );
}
