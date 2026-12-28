"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  LockKeyhole as VaultIcon,
  Users,
  AlertTriangle,
  PauseCircle,
  ChevronRight,
  Plus,
  KeyRound,
  ShieldCheck,
  X,
} from "lucide-react";
import { api, APIError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLocale, useTranslations } from "next-intl";
import { useFormat } from "@/i18n/use-format";
import { getDaysUntil, getHoursUntil } from "@/lib/utils";
import { useAuthStore } from "@/store/auth";
import type { SwitchSettings, Vault } from "@/types";
import { useState, useEffect } from "react";

const GREETINGS = ["welcomeBack", "hey", "heyThere", "hi", "goodToSeeYou"] as const;

function getDashboardSubtitleKey(sw: SwitchSettings | undefined, allDone: boolean) {
  if (!sw || sw.status === "inactive") {
    return "subtitle.setup" as const;
  }
  if (sw.status === "delivered") return "subtitle.delivered" as const;
  if (sw.status === "triggered") {
    const abortOpen = sw.abort_deadline ? new Date(sw.abort_deadline) > new Date() : false;
    return abortOpen
      ? ("subtitle.pendingDelivery" as const)
      : ("subtitle.deliveryInProgress" as const);
  }
  if (sw.status === "paused") return "subtitle.paused" as const;
  // active
  const hoursUntil = sw.next_checkin_deadline ? getHoursUntil(sw.next_checkin_deadline) : null;
  if (hoursUntil !== null && hoursUntil < 0) return "subtitle.overdue" as const;
  if (hoursUntil !== null && hoursUntil < 24) return "subtitle.comingSoon" as const;
  return "subtitle.ready" as const;
}

export default function DashboardPage() {
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");
  const language = useLocale();
  const { formatRelativeDate } = useFormat();
  const { user } = useAuthStore();
  const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);

  const { data: switchData } = useQuery({
    queryKey: ["switch"],
    queryFn: () => api.getSwitch(),
  });

  const { data: vaultsData } = useQuery({
    queryKey: ["vaults"],
    queryFn: () => api.listVaults(),
  });

  const { data: beneficiariesData } = useQuery({
    queryKey: ["beneficiaries"],
    queryFn: () => api.listBeneficiaries(),
  });

  const vaultsLoaded = (vaultsData as Vault[] | undefined) ?? [];

  const { data: vaultAccessData } = useQuery({
    queryKey: ["vault-access-check"],
    queryFn: async () => {
      const results = await Promise.all(vaultsLoaded.map((v) => api.getVaultBeneficiaries(v.id)));
      return results.some((r) => r.length > 0);
    },
    enabled: vaultsLoaded.length > 0,
  });

  const sw = switchData as SwitchSettings | undefined;
  const vaults = vaultsLoaded;
  const beneficiaries = (beneficiariesData as Array<{ id: string }> | undefined) ?? [];

  const [showChecklist, setShowChecklist] = useState(false);

  const setupSteps = [
    {
      id: "vault",
      label: t("steps.vault.label"),
      done: vaults.length > 0,
      href: "/vaults",
      cta: t("steps.vault.cta"),
    },
    {
      id: "beneficiary",
      label: t("steps.beneficiary.label"),
      done: beneficiaries.length > 0,
      href: "/beneficiaries",
      cta: t("steps.beneficiary.cta"),
    },
    {
      id: "access",
      label: t("steps.access.label"),
      done: vaultAccessData === true,
      href: "/vaults",
      cta: t("steps.access.cta"),
    },
    {
      id: "switch",
      label: t("steps.switch.label"),
      done: !!sw && sw.status !== "inactive",
      href: "/settings",
      cta: t("steps.switch.cta"),
    },
  ];

  const allDone = setupSteps.every((s) => s.done);

  return (
    <div className="space-y-6">
      {/* Greeting */}
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">
          {user?.display_name
            // A Vietnamese name starts with the family name, so use the full name.
            ? t(`greeting.named.${greeting}`, { name: language === "vi" ? user.display_name : user.display_name.split(" ")[0] })
            : t(`greeting.plain.${greeting}`)}
        </h1>
        <p className="text-sm text-text-secondary mt-1">
          {t(getDashboardSubtitleKey(sw, allDone))}
        </p>
      </div>

      {/* Security nudges */}
      <SecurityNudges />

      {/* Setup checklist */}
      {(!allDone || showChecklist) && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-base">{t("checklist.title")}</CardTitle>
            {showChecklist && allDone && (
              <button
                onClick={() => setShowChecklist(false)}
                className="text-xs text-text-muted hover:text-text-secondary underline underline-offset-2"
              >
                {t("dismiss")}
              </button>
            )}
          </CardHeader>
          <CardContent className="divide-y divide-border">
            {setupSteps.map((step) => (
              <div key={step.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
                <div className="flex items-center gap-3">
                  {step.done ? (
                    <CheckCircle2 className="h-5 w-5 text-success-600 flex-shrink-0" />
                  ) : (
                    <div className="h-5 w-5 rounded-full border-2 border-border flex-shrink-0" />
                  )}
                  <span className={step.done ? "text-sm text-text-muted line-through" : "text-sm text-text-primary"}>
                    {step.label}
                  </span>
                </div>
                {!step.done && (
                  <Button asChild size="sm" variant="outline">
                    <Link href={step.href}>{step.cta}</Link>
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Switch status card */}
      <SwitchStatusCard sw={sw} />

      {/* Stats row */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <StatCard
          label={t("stats.vaults")}
          value={vaults.length}
          icon={<VaultIcon className="h-4 w-4" />}
          href="/vaults"
        />
        <StatCard
          label={t("stats.beneficiaries")}
          value={beneficiaries.length}
          icon={<Users className="h-4 w-4" />}
          href="/beneficiaries"
        />
        <StatCard
          label={t("stats.lastCheckin")}
          value={sw?.last_checkin_at ? formatRelativeDate(sw.last_checkin_at) : tc("time.never")}
          icon={<Clock className="h-4 w-4" />}
          href="/settings"
          small
        />
      </div>

      {/* Recent vaults */}
      {vaults.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-medium text-text-secondary uppercase tracking-wide">
              {t("recent.title")}
            </h2>
            <Button asChild variant="ghost" size="sm" className="gap-1">
              <Link href="/vaults">
                {t("recent.viewAll")} <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
          <div className="space-y-2">
            {vaults.slice(0, 3).map((vault) => (
              <VaultRow key={vault.id} vault={vault} />
            ))}
          </div>
        </div>
      )}

      {/* Review setup prompt (shown when all steps complete and checklist is hidden) */}
      {allDone && !showChecklist && (
        <div className="flex items-center justify-between px-4 py-3 rounded-lg border border-border bg-surface">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-success-600 flex-shrink-0" />
            <span className="text-sm text-text-secondary">{t("checklist.complete")}</span>
          </div>
          <button
            onClick={() => setShowChecklist(true)}
            className="text-xs text-text-muted hover:text-text-secondary underline underline-offset-2"
          >
            {t("checklist.review")}
          </button>
        </div>
      )}

      {vaults.length === 0 && allDone === false && (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-10 gap-3">
            <VaultIcon className="h-8 w-8 text-text-muted" />
            <p className="text-sm text-text-secondary text-center">
              {t("empty.body")}
            </p>
            <Button asChild size="sm">
              <Link href="/vaults">
                <Plus className="h-4 w-4 mr-1.5" />
                {t("empty.cta")}
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function SecurityNudges() {
  const t = useTranslations("dashboard");
  const { user } = useAuthStore();
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem("dearones_nudge_dismissed") ?? "[]");
      setDismissed(new Set(stored));
    } catch { /* ignore */ }
  }, []);

  const dismiss = (key: string) => {
    setDismissed((prev) => {
      const next = new Set(prev).add(key);
      localStorage.setItem("dearones_nudge_dismissed", JSON.stringify([...next]));
      return next;
    });
  };

  if (!user) return null;

  const nudges = [
    !user.has_recovery_key && !dismissed.has("recovery_key") && {
      key: "recovery_key",
      icon: <KeyRound className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />,
      title: t("nudges.recoveryKey.title"),
      body: t("nudges.recoveryKey.body"),
      cta: t("nudges.recoveryKey.cta"),
      href: "/settings#security",
    },
    !user.mfa_enabled && !dismissed.has("mfa") && {
      key: "mfa",
      icon: <ShieldCheck className="h-4 w-4 text-amber-600 flex-shrink-0 mt-0.5" />,
      title: t("nudges.mfa.title"),
      body: t("nudges.mfa.body"),
      cta: t("nudges.mfa.cta"),
      href: "/settings#security",
    },
  ].filter(Boolean) as { key: string; icon: React.ReactNode; title: string; body: string; cta: string; href: string }[];

  if (nudges.length === 0) return null;

  return (
    <div className="space-y-2">
      {nudges.map((nudge) => (
        <div key={nudge.key} className="flex items-start gap-3 px-4 py-3 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700/50">
          {nudge.icon}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-amber-900 dark:text-amber-300">{nudge.title}</p>
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">{nudge.body}</p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <Button asChild size="sm" variant="outline" className="border-amber-300 text-amber-800 hover:bg-amber-100 dark:border-amber-700/50 dark:text-amber-400 dark:hover:bg-amber-950/50 h-7 text-xs">
              <Link href={nudge.href}>{nudge.cta}</Link>
            </Button>
            <button
              onClick={() => dismiss(nudge.key)}
              className="text-amber-500 hover:text-amber-700"
              aria-label={t("dismiss")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function SwitchStatusCard({ sw }: { sw?: SwitchSettings }) {
  const t = useTranslations("dashboard");
  const { formatRelativeDate, formatDate, formatDeadlineCountdown } = useFormat();
  const queryClient = useQueryClient();
  const { data: branding } = useQuery({ queryKey: ["branding"], queryFn: () => api.getBranding(), staleTime: Infinity });
  const loginCountsAsCheckin = branding?.login_counts_as_checkin !== "false";

  const checkInMutation = useMutation({
    mutationFn: () => api.checkIn(),
    onSuccess: () => {
      toast({ title: t("toast.checkedIn"), variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["switch"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("toast.checkinFailed"), variant: "destructive" });
    },
  });

  const abortMutation = useMutation({
    mutationFn: () => api.abortTrigger(),
    onSuccess: () => {
      toast({ title: t("toast.deliveryCancelled"), variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["switch"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("toast.cancelFailed"), variant: "destructive" });
    },
  });

  const revokeDeliveriesMutation = useMutation({
    mutationFn: () => api.revokeDeliveries(),
    onSuccess: (data) => {
      const n = data.revoked;
      toast({
        title: n > 0
          ? t("toast.revoked", { count: n })
          : t("toast.revokedNone"),
        variant: "success",
      });
      queryClient.invalidateQueries({ queryKey: ["switch"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("toast.revokeFailed"), variant: "destructive" });
    },
  });

  const handleImHere = () => {
    if (window.confirm(t("confirm.abort"))) {
      abortMutation.mutate();
    }
  };

  const handleRevokeAndReset = () => {
    if (window.confirm(t("confirm.revoke"))) {
      revokeDeliveriesMutation.mutate();
    }
  };

  if (!sw || sw.status === "inactive") {
    return (
      <Card className="border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700/50">
        <CardContent className="flex items-start gap-3 py-4">
          <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-amber-800 dark:text-amber-300">{t("card.inactiveTitle")}</p>
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
              {t("card.inactiveBody")}
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="border-amber-300 text-amber-700 hover:bg-amber-100 dark:border-amber-700/50 dark:text-amber-400 dark:hover:bg-amber-950/50 flex-shrink-0">
            <Link href="/settings">{t("card.setUp")}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (sw.status === "paused") {
    return (
      <Card className="border-border">
        <CardContent className="flex items-start gap-3 py-4">
          <PauseCircle className="h-5 w-5 text-text-muted flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-text-primary">{t("card.pausedTitle")}</p>
            <p className="text-xs text-text-secondary mt-0.5">
              {sw.paused_until
                ? t("card.resumes", { date: formatDate(sw.paused_until) })
                : t("card.pausedIndefinitely")}
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="flex-shrink-0">
            <Link href="/settings">{t("card.manage")}</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (sw.status === "triggered") {
    const abortWindowOpen = sw.abort_deadline
      ? new Date(sw.abort_deadline) > new Date()
      : false;
    return (
      <Card className="border-destructive bg-destructive-50 dark:bg-destructive/10">
        <CardContent className="flex items-start gap-3 py-4">
          <AlertTriangle className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-destructive dark:text-destructive">{t("card.triggeredTitle")}</p>
            <p className="text-xs text-destructive/85 dark:text-destructive/75 mt-0.5">
              {abortWindowOpen
                ? t("card.abortCloses", { time: formatRelativeDate(sw.abort_deadline!) })
                : t("card.inProgress")}
            </p>
          </div>
          <div className="flex gap-2 flex-shrink-0">
            {abortWindowOpen ? (
              <Button
                size="sm"
                variant="destructive"
                loading={abortMutation.isPending}
                onClick={handleImHere}
              >
                {t("card.imHere")}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                loading={revokeDeliveriesMutation.isPending}
                onClick={handleRevokeAndReset}
                className="border-destructive/40 text-destructive hover:bg-destructive/10 dark:bg-transparent dark:hover:bg-destructive/20"
              >
                {t("card.revokeReset")}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  if (sw.status === "delivered") {
    return (
      <Card className="border-destructive bg-destructive-50 dark:bg-destructive/10">
        <CardContent className="flex items-start gap-3 py-4">
          <CheckCircle2 className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-destructive">{t("card.deliveredTitle")}</p>
            <p className="text-xs text-destructive/85 dark:text-destructive/75 mt-0.5">
              {t("card.deliveredBody")}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            loading={revokeDeliveriesMutation.isPending}
            onClick={handleRevokeAndReset}
            className="border-destructive/40 text-destructive hover:bg-destructive/10 dark:bg-transparent dark:hover:bg-destructive/20 flex-shrink-0"
          >
            {t("card.revokeReset")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  // Active
  const daysUntil = sw.next_checkin_deadline ? getDaysUntil(sw.next_checkin_deadline) : null;
  const hoursUntil = sw.next_checkin_deadline ? getHoursUntil(sw.next_checkin_deadline) : null;
  const isOverdue = hoursUntil !== null && hoursUntil < 0;
  const isUrgent = !isOverdue && hoursUntil !== null && hoursUntil < 24;

  if (isOverdue) {
    return (
      <Card className="border-destructive bg-destructive-50 dark:bg-destructive/10">
        <CardContent className="flex items-start gap-3 py-4">
          <AlertTriangle className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-destructive">{t("card.overdueTitle")}</p>
            <p className="text-xs text-destructive/85 dark:text-destructive/75 mt-0.5">
              {t("card.overdueBody")}
            </p>
          </div>
          <Button
            size="sm"
            variant="destructive"
            loading={checkInMutation.isPending}
            onClick={() => checkInMutation.mutate()}
            className="flex-shrink-0"
          >
            {t("card.checkInNow")}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className={isUrgent ? "border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700/50" : "border-border"}>
      <CardContent className="flex items-start gap-3 py-4">
        <CheckCircle2 className={`h-5 w-5 flex-shrink-0 mt-0.5 ${isUrgent ? "text-amber-600 dark:text-amber-400" : "text-success-600"}`} />
        <div className="flex-1 min-w-0">
          <p className={`text-sm font-medium ${isUrgent ? "text-amber-800 dark:text-amber-300" : "text-text-primary"}`}>
            {t("card.activeTitle")}
          </p>
          <p className={`text-xs mt-0.5 ${isUrgent ? "text-amber-700 dark:text-amber-400" : "text-text-secondary"}`}>
            {sw.next_checkin_deadline
              ? isUrgent
                ? t("card.checkInSoon", { time: formatDeadlineCountdown(sw.next_checkin_deadline) })
                : daysUntil !== null && daysUntil > 0
                  ? t("card.nextDueDays", { count: daysUntil })
                  : t("card.nextDueToday")
              : t("card.waitingFirst")}
          </p>
        </div>
        <div className="flex-shrink-0 text-right space-y-1">
          <Button
            size="sm"
            variant={isUrgent ? "warning" : "outline"}
            loading={checkInMutation.isPending}
            onClick={() => checkInMutation.mutate()}
          >
            {t("card.checkIn")}
          </Button>
          {loginCountsAsCheckin && <p className="text-xs text-text-muted">{t("card.loginCounts")}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

function StatCard({
  label,
  value,
  icon,
  href,
  small,
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
  href: string;
  small?: boolean;
}) {
  return (
    <Link href={href} className="block">
      <Card className="card-hover">
        <CardContent className="py-4 px-4">
          <div className="flex items-center gap-2 text-text-muted mb-2">
            {icon}
            <span className="text-xs font-medium uppercase tracking-wide">{label}</span>
          </div>
          <p className={`font-semibold text-text-primary ${small ? "text-base" : "text-2xl"}`}>
            {value}
          </p>
        </CardContent>
      </Card>
    </Link>
  );
}

function VaultRow({ vault }: { vault: Vault }) {
  return (
    <Link href={`/vaults/${vault.id}`}>
      <div className="flex items-center justify-between px-4 py-3 rounded-lg border border-border bg-surface hover:border-primary/30 hover:bg-surface-muted transition-colors">
        <div className="flex items-center gap-3 min-w-0">
          <VaultIcon className="h-4 w-4 text-text-muted flex-shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-text-primary truncate">{vault.name}</p>
            {vault.description && (
              <p className="text-xs text-text-muted truncate">{vault.description}</p>
            )}
          </div>
        </div>
        <ChevronRight className="h-4 w-4 text-text-muted flex-shrink-0 ml-2" />
      </div>
    </Link>
  );
}
