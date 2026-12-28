"use client";

import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { Toaster } from "@/components/ui/toaster";
import { api } from "@/lib/api";
import { applyAccentColor } from "@/lib/branding";
import { ThemeProvider } from "@/components/theme-provider";
import { isLanguage } from "@/i18n/config";
import { useLanguage } from "@/i18n/use-language";
import { useAuthStore } from "@/store/auth";

function BrandingApplier() {
  const { data } = useQuery({
    queryKey: ["branding"],
    queryFn: () => api.getBranding(),
    staleTime: Infinity,
  });

  useEffect(() => {
    if (data?.accent_color) {
      applyAccentColor(data.accent_color);
    }
  }, [data?.accent_color]);

  return null;
}

/** Uses the language of the account after a login, also on a new device. */
function LanguageApplier() {
  const [language, setLanguage] = useLanguage();
  const accountLanguage = useAuthStore((s) => s.user?.language);

  useEffect(() => {
    if (isLanguage(accountLanguage) && accountLanguage !== language) setLanguage(accountLanguage);
  }, [accountLanguage, language, setLanguage]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            retry: (failureCount, error: unknown) => {
              // Don't retry on 401/403
              if (
                error instanceof Error &&
                "status" in error &&
                (error as { status: number }).status < 500
              ) {
                return false;
              }
              return failureCount < 2;
            },
          },
        },
      })
  );

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrandingApplier />
        <LanguageApplier />
        {children}
        <Toaster />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
