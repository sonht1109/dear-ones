"use client";

import { DEFAULT_APP_NAME, LOGO_SVG } from "@/lib/brand";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  LayoutDashboard,
  LockKeyhole as Vault,
  Users,
  Settings,
  LogOut,
  ShieldEllipsis,
  ShieldAlert,
  Sun,
  Moon,
  Monitor,
  MoreHorizontal,
} from "lucide-react";
import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

const navItems = [
  { href: "/dashboard", labelKey: "dashboard" as const, icon: LayoutDashboard },
  { href: "/vaults", labelKey: "vaults" as const, icon: Vault },
  { href: "/contacts", labelKey: "contacts" as const, icon: Users },
  { href: "/settings", labelKey: "settings" as const, icon: Settings },
];

const adminNavItem = { href: "/admin", labelKey: "admin" as const, icon: ShieldAlert };

export function Sidebar() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const { theme, setTheme } = useTheme();
  const allNavItems = user?.role === "admin" ? [...navItems, adminNavItem] : navItems;
  const { data: branding } = useQuery({
    queryKey: ["branding"],
    queryFn: () => api.getBranding(),
    staleTime: Infinity,
  });
  const appName = branding?.app_name || DEFAULT_APP_NAME;

  return (
    <aside className="flex h-full w-60 flex-col bg-shell text-white">
      {/* Logo */}
      <div className="flex items-center gap-3 px-5 pb-4 pt-6">
        {branding?.app_name ? (
          <ShieldEllipsis className="h-6 w-6 text-accent" aria-hidden />
        ) : (
          <img src={LOGO_SVG} alt={appName} className="h-10 w-10" />
        )}
        <span className="text-lg font-bold">{appName}</span>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-4 px-3" aria-label={t("mainNavigation")}>
        <ul className="flex flex-col gap-0.5">
          {allNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={cn(
                    "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors duration-150 focus-visible:outline-accent",
                    isActive
                      ? "bg-white/15 font-semibold text-white"
                      : "font-medium text-white/80 hover:bg-white/10 hover:text-white"
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  <Icon className="h-4 w-4 flex-shrink-0" aria-hidden />
                  {t(item.labelKey)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Theme toggle */}
      <div className="px-3 pb-2">
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="flex-1 text-sm text-white/80">{t("appearance")}</span>
          <div className="flex overflow-hidden rounded-md border border-white/25">
            {([["light", Sun], ["system", Monitor], ["dark", Moon]] as const).map(([mode, Icon]) => (
              <button
                key={mode}
                onClick={() => setTheme(mode)}
                aria-label={t(`theme.${mode}`)}
                aria-pressed={theme === mode}
                className={cn(
                  "p-2 transition-colors focus-visible:outline-accent",
                  theme === mode
                    ? "bg-white text-shell dark:text-black"
                    : "text-white/80 hover:bg-white/10"
                )}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* User + logout */}
      <div className="border-t border-white/15 p-3">
        <div className="mb-1 px-3 pt-1">
          <p className="truncate text-sm font-semibold">
            {user?.display_name}
          </p>
          <p className="truncate text-xs text-white/75">{user?.email}</p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start gap-3 px-3 font-medium text-white/80 hover:bg-white/10 hover:text-white"
          onClick={() => { logout(); router.replace("/login"); }}
        >
          <LogOut className="h-4 w-4" aria-hidden />
          {t("signOut")}
        </Button>
      </div>
    </aside>
  );
}

// Mobile bottom navigation
export function MobileNav() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const { theme, setTheme } = useTheme();
  const [moreOpen, setMoreOpen] = useState(false);

  const coreItems = [
    { href: "/dashboard", labelKey: "dashboard" as const, icon: LayoutDashboard },
    { href: "/vaults", labelKey: "vaults" as const, icon: Vault },
    { href: "/contacts", labelKey: "contacts" as const, icon: Users },
    { href: "/settings", labelKey: "settings" as const, icon: Settings },
  ];

  const moreItems = [
    ...(user?.role === "admin" ? [adminNavItem] : []),
  ];

  return (
    <>
      <nav
        className="mobile-nav fixed bottom-0 left-0 right-0 z-50 flex border-t border-border bg-surface md:hidden"
        aria-label={t("mobileNavigation")}
      >
        {coreItems.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-1 flex-col items-center gap-1 py-3 px-1 text-xs transition-colors",
                isActive ? "font-semibold text-primary" : "font-medium text-text-muted"
              )}
              aria-current={isActive ? "page" : undefined}
            >
              <Icon className="h-5 w-5" aria-hidden />
              {t(item.labelKey)}
            </Link>
          );
        })}

        <button
          onClick={() => setMoreOpen(true)}
          className={cn(
            "flex flex-1 flex-col items-center gap-1 py-3 px-1 text-xs font-medium transition-colors",
            moreOpen ? "text-primary-600" : "text-text-muted"
          )}
          aria-label={t("moreOptions")}
        >
          <MoreHorizontal className="h-5 w-5" aria-hidden />
          {t("more")}
        </button>
      </nav>

      {/* More drawer */}
      {moreOpen && (
        <>
          <div
            className="fixed inset-0 z-[60] bg-black/40 md:hidden"
            onClick={() => setMoreOpen(false)}
          />
          <div className="fixed bottom-0 left-0 right-0 z-[70] bg-surface border-t border-border rounded-t-2xl pb-8 md:hidden">
            {/* Drag handle */}
            <div className="flex justify-center pt-3 pb-2">
              <div className="h-1 w-10 rounded-full bg-border" />
            </div>

            <div className="px-4 space-y-1">
              {moreItems.map((item) => {
                const Icon = item.icon;
                const isActive = pathname === item.href || pathname.startsWith(item.href + "/");
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    className={cn(
                      "flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium transition-colors",
                      isActive ? "bg-primary-50 text-primary-600" : "text-text-primary hover:bg-surface-muted"
                    )}
                  >
                    <Icon className="h-5 w-5 flex-shrink-0" aria-hidden />
                    {t(item.labelKey)}
                  </Link>
                );
              })}

              <div className="h-px bg-border my-2" />

              <div className="flex items-center gap-3 px-3 py-3">
                <span className="text-sm font-medium text-text-primary flex-1">{t("appearance")}</span>
                <div className="flex rounded-md border border-border overflow-hidden">
                  {([["light", Sun], ["system", Monitor], ["dark", Moon]] as const).map(([mode, Icon]) => (
                    <button
                      key={mode}
                      onClick={() => { setTheme(mode); setMoreOpen(false); }}
                      aria-label={t(`theme.${mode}`)}
                      className={cn(
                        "p-2 transition-colors",
                        theme === mode
                          ? "bg-primary text-primary-foreground"
                          : "text-text-muted hover:bg-surface-muted"
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={() => { logout(); setMoreOpen(false); router.replace("/login"); }}
                className="flex w-full items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium text-text-primary hover:bg-surface-muted transition-colors"
              >
                <LogOut className="h-5 w-5 flex-shrink-0" aria-hidden />
                {t("signOut")}
              </button>

              <div className="border-t border-border mt-2 pt-3 px-3">
                <p className="text-sm font-medium text-text-primary truncate">{user?.display_name}</p>
                <p className="text-xs text-text-muted truncate">{user?.email}</p>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
