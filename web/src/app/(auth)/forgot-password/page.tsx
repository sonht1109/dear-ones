"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, APIError } from "@/lib/api";
import { CheckCircle2 } from "lucide-react";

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
      <div className="text-center space-y-4">
        <div className="h-12 w-12 rounded-full bg-success-50 flex items-center justify-center mx-auto">
          <CheckCircle2 className="h-6 w-6 text-success-700" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-text-primary">{t("checkEmail")}</h1>
          <p className="text-sm text-text-secondary mt-2">
            {t("forgot.sentText")}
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
      <h1 className="text-xl font-semibold text-text-primary mb-1">{t("forgot.title")}</h1>
      <p className="text-sm text-text-secondary mb-6">
        {t("forgot.intro")}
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
          {t("forgot.send")}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-text-secondary">
        {t.rich("forgot.remember", {
          link: (c) => <Link href="/login" className="text-primary font-medium hover:underline">{c}</Link>,
        })}
      </p>

      <div className="mt-6 pt-5 border-t border-border">
        <p className="text-center text-sm text-text-secondary">
          {t("forgot.haveKey")}
        </p>
        <Link
          href="/recover"
          className="block w-full text-center text-sm text-primary font-medium hover:underline mt-1"
        >
          {t("forgot.recover")}
        </Link>
      </div>
    </>
  );
}
