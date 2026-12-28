"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { PublicTitle } from "@/components/public-frame";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/input";
import { toast } from "@/components/ui/toaster";
import { derivePasswordKeys, unwrapMEK, storeMEK, getCryptoSession } from "@/lib/crypto";
import { safeReturnPath } from "@/lib/utils";
import { useAuthStore } from "@/store/auth";
import type { Argon2Params } from "@/types";

export default function UnlockPage() {
  return (
    <Suspense>
      <UnlockForm />
    </Suspense>
  );
}

function UnlockForm() {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, logout } = useAuthStore();
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);


  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;

    const session = getCryptoSession();
    if (!session) {
      // No session data — need full login
      router.replace("/login");
      return;
    }

    setIsLoading(true);
    try {
      const { mekEnvelope, mekSalt, argon2Params: argon2ParamsStr } = session;
      const argon2Params: Argon2Params = JSON.parse(argon2ParamsStr);
      const { kek } = await derivePasswordKeys(password, mekSalt, argon2Params);
      const mek = await unwrapMEK(mekEnvelope, kek);
      storeMEK(mek);
      router.replace(safeReturnPath(searchParams.get("return"), "/vaults"));
    } catch {
      toast({ title: t("unlock.wrongPassword"), variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      <PublicTitle title={t("unlock.title")}>
        {user?.display_name
          ? t("unlock.promptNamed", { name: user.display_name })
          : t("unlock.prompt")}
      </PublicTitle>

      <form onSubmit={handleUnlock} className="mt-8 space-y-5">
        <PasswordInput
          label={tc("password")}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus
          autoComplete="current-password"
        />

        <Button type="submit" size="lg" className="w-full" disabled={isLoading || !password}>
          {isLoading ? t("unlock.unlocking") : t("unlock.submit")}
        </Button>
      </form>

      <Button
        type="button"
        variant="ghost"
        className="mt-3 h-11 w-full"
        onClick={() => {
          logout();
          router.replace("/login");
        }}
      >
        {t("unlock.otherUser")}
      </Button>
    </>
  );
}
