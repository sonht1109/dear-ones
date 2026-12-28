"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  CheckCircle2,
  ChevronRight,
  Circle,
  KeyRound,
  LockKeyhole as VaultIcon,
  MailCheck,
  Pause,
  Plus,
  Power,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { CalendarLeaf, type Leaf } from "@/components/calendar-leaf";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toaster";
import { useFormat } from "@/i18n/use-format";
import { api, APIError } from "@/lib/api";
import { cn, getDaysUntil, getHoursUntil } from "@/lib/utils";
import { useAuthStore } from "@/store/auth";
import type { Beneficiary, SwitchSettings, Vault } from "@/types";

const GREETINGS = ["welcomeBack", "hey", "heyThere", "hi", "goodToSeeYou"] as const;
const TEAR_MS = 600;
const LIST_LIMIT = 4;

type SwitchState = "inactive" | "paused" | "abortable" | "delivering" | "delivered" | "overdue" | "soon" | "active";

function getSwitchState(sw: SwitchSettings): SwitchState {
  if (sw.status === "triggered") {
    return sw.abort_deadline && new Date(sw.abort_deadline) > new Date() ? "abortable" : "delivering";
  }
  if (sw.status !== "active") return sw.status;
  const hours = getHoursUntil(sw.next_checkin_deadline);
  if (hours === null) return "active";
  if (new Date(sw.next_checkin_deadline!) < new Date()) return "overdue";
  return hours < 24 ? "soon" : "active";
}

export default function DashboardPage() {
  const switchQuery = useQuery({ queryKey: ["switch"], queryFn: () => api.getSwitch() });
  const vaultsQuery = useQuery({ queryKey: ["vaults"], queryFn: () => api.listVaults() });
  const beneficiariesQuery = useQuery({ queryKey: ["beneficiaries"], queryFn: () => api.listBeneficiaries() });

  const sw = switchQuery.data as SwitchSettings | undefined;
  const vaults = vaultsQuery.data as Vault[] | undefined;
  const beneficiaries = beneficiariesQuery.data as Beneficiary[] | undefined;

  const accessQuery = useQuery({
    queryKey: ["vault-access-check"],
    queryFn: async () => {
      const results = await Promise.all((vaults ?? []).map((v) => api.getVaultBeneficiaries(v.id)));
      return results.some((r) => r.length > 0);
    },
    enabled: !!vaults?.length,
  });

  const loaded = !!sw && !!vaults && !!beneficiaries && (vaults.length === 0 || accessQuery.data !== undefined);
  const setup = loaded
    ? {
        vault: vaults.length > 0,
        beneficiary: beneficiaries.length > 0,
        access: accessQuery.data === true,
        switch: sw.status !== "inactive",
      }
    : undefined;

  return (
    <div className="space-y-12">
      <SwitchPanel
        sw={sw}
        failed={switchQuery.isError}
        onRetry={() => switchQuery.refetch()}
        setupDone={setup && Object.values(setup).every(Boolean)}
      />
      {setup && <TodoList setup={setup} />}
      <div className="grid gap-x-10 gap-y-12 lg:grid-cols-2">
        <VaultList vaults={vaults} />
        <BeneficiaryList beneficiaries={beneficiaries} />
      </div>
    </div>
  );
}

function SwitchPanel({
  sw,
  failed,
  onRetry,
  setupDone,
}: {
  sw?: SwitchSettings;
  failed: boolean;
  onRetry: () => void;
  setupDone?: boolean;
}) {
  const t = useTranslations("dashboard");
  const language = useLocale();
  const { user } = useAuthStore();
  const { formatDate, formatDateTime, formatRelativeDate } = useFormat();
  const queryClient = useQueryClient();
  const [greeting] = useState(() => GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);
  const [torn, setTorn] = useState<Leaf | null>(null);
  const { data: branding } = useQuery({ queryKey: ["branding"], queryFn: () => api.getBranding(), staleTime: Infinity });
  const loginCountsAsCheckin = branding?.login_counts_as_checkin !== "false";

  useEffect(() => {
    if (!torn) return;
    const timer = setTimeout(() => setTorn(null), TEAR_MS);
    return () => clearTimeout(timer);
  }, [torn]);

  const state = sw && getSwitchState(sw);
  const leaf = sw && state && getLeaf(sw, state);

  function getLeaf(sw: SwitchSettings, state: SwitchState): Leaf {
    const icon = "my-3 h-20 w-20 stroke-[1.5]";
    const hoursLeaf = (deadline: string, tone: Leaf["tone"], heading: string): Leaf => {
      const hours = Math.max(1, getHoursUntil(deadline) ?? 1);
      return { tone, heading, value: hours, unit: t("leaf.hoursLeft", { count: hours }), footer: formatDateTime(deadline) };
    };
    switch (state) {
      case "inactive":
        return { tone: "quiet", heading: t("leaf.nextCheckin"), value: <Power className={icon} aria-hidden />, footer: t("leaf.off") };
      case "paused":
        return {
          tone: "quiet",
          heading: t("leaf.paused"),
          value: <Pause className={icon} aria-hidden />,
          footer: sw.paused_until ? t("card.resumes", { date: formatDate(sw.paused_until) }) : t("card.pausedIndefinitely"),
        };
      case "abortable":
        return hoursLeaf(sw.abort_deadline!, "alarm", t("leaf.abort"));
      case "delivering":
        return { tone: "alarm", heading: t("leaf.delivering"), value: <Send className={icon} aria-hidden />, footer: formatDate(sw.triggered_at) };
      case "delivered":
        return { tone: "alarm", heading: t("leaf.delivered"), value: <MailCheck className={icon} aria-hidden />, footer: formatDate(sw.triggered_at) };
      case "overdue":
        return { tone: "alarm", heading: t("card.overdueTitle"), value: 0, unit: t("leaf.daysLeft", { count: 0 }), footer: formatDateTime(sw.next_checkin_deadline) };
      case "soon":
        return hoursLeaf(sw.next_checkin_deadline!, "soon", t("leaf.nextCheckin"));
      case "active": {
        if (!sw.next_checkin_deadline) {
          return { tone: "calm", heading: t("leaf.nextCheckin"), value: sw.check_in_interval_days, unit: t("leaf.daysLeft", { count: sw.check_in_interval_days }), footer: t("card.waitingFirst") };
        }
        const days = getDaysUntil(sw.next_checkin_deadline) ?? 0;
        return { tone: "calm", heading: t("leaf.nextCheckin"), value: days, unit: t("leaf.daysLeft", { count: days }), footer: formatDate(sw.next_checkin_deadline) };
      }
    }
  }

  const showError = (fallback: string) => (err: unknown) =>
    toast({ title: err instanceof APIError ? err.message : fallback, variant: "destructive" });
  const resetDone = (title: string) => {
    if (leaf) setTorn(leaf);
    toast({ title, variant: "success" });
    queryClient.invalidateQueries({ queryKey: ["switch"] });
  };

  const checkIn = useMutation({
    mutationFn: () => api.checkIn(),
    onSuccess: () => resetDone(t("toast.checkedIn")),
    onError: showError(t("toast.checkinFailed")),
  });
  const abort = useMutation({
    mutationFn: () => api.abortTrigger(),
    onSuccess: () => resetDone(t("toast.deliveryCancelled")),
    onError: showError(t("toast.cancelFailed")),
  });
  const revoke = useMutation({
    mutationFn: () => api.revokeDeliveries(),
    onSuccess: ({ revoked }) =>
      resetDone(revoked > 0 ? t("toast.revoked", { count: revoked }) : t("toast.revokedNone")),
    onError: showError(t("toast.revokeFailed")),
  });

  const message: Record<SwitchState, { title: string; body: string }> = {
    inactive: { title: t("card.inactiveTitle"), body: t("card.inactiveBody") },
    paused: { title: t("card.pausedTitle"), body: t("paused") },
    abortable: { title: t("card.triggeredTitle"), body: t("subtitle.pendingDelivery") },
    delivering: { title: t("card.triggeredTitle"), body: t("card.inProgress") },
    delivered: { title: t("card.deliveredTitle"), body: t("card.deliveredBody") },
    overdue: { title: t("card.overdueTitle"), body: t("card.overdueBody") },
    soon: { title: t("card.activeTitle"), body: t("subtitle.comingSoon") },
    active: { title: t("card.activeTitle"), body: setupDone === false ? t("subtitle.almostReady") : t("subtitle.ready") },
  };
  const alarm = leaf?.tone === "alarm";
  const canCheckIn = state === "active" || state === "soon" || state === "overdue";

  function action() {
    if (state === "inactive" || state === "paused") {
      return (
        <Button asChild size="lg" variant={state === "inactive" ? "default" : "outline"} className="w-full sm:w-auto">
          <Link href="/settings">{state === "inactive" ? t("card.setUp") : t("card.manage")}</Link>
        </Button>
      );
    }
    if (state === "abortable") {
      return (
        <Button
          size="lg"
          className="w-full sm:w-auto"
          loading={abort.isPending}
          onClick={() => window.confirm(t("confirm.abort")) && abort.mutate()}
        >
          {t("card.imHere")}
        </Button>
      );
    }
    if (state === "delivering" || state === "delivered") {
      return (
        <Button
          size="lg"
          variant="destructive"
          className="w-full sm:w-auto"
          loading={revoke.isPending}
          onClick={() => window.confirm(t("confirm.revoke")) && revoke.mutate()}
        >
          {t("card.revokeReset")}
        </Button>
      );
    }
    return (
      <Button size="lg" className="w-full sm:w-auto" loading={checkIn.isPending} onClick={() => checkIn.mutate()}>
        {state === "overdue" ? t("card.checkInNow") : t("card.checkIn")}
      </Button>
    );
  }

  return (
    <section className="grid items-center gap-x-12 gap-y-6 md:grid-cols-[18rem_1fr] md:grid-rows-[1fr_auto_auto_1fr]">
      <div className="md:col-start-2 md:row-start-2">
        <h1 className="text-balance text-2xl font-bold tracking-tight text-text-primary md:text-3xl">
          {user?.display_name
            // A Vietnamese name starts with the family name, so use the full name.
            ? t(`greeting.named.${greeting}`, { name: language === "vi" ? user.display_name : user.display_name.split(" ")[0] })
            : t(`greeting.plain.${greeting}`)}
        </h1>
        {state && (
          <div className="mt-2 max-w-prose text-base" role={alarm ? "alert" : undefined}>
            <p className={cn("font-semibold", alarm ? "text-destructive" : "text-text-primary")}>{message[state].title}</p>
            <p className="text-text-secondary">{message[state].body}</p>
          </div>
        )}
        {!sw && failed && (
          <div className="mt-2 max-w-prose text-base" role="alert">
            <p className="font-semibold text-destructive">{t("loadError.title")}</p>
            <p className="text-text-secondary">{t("loadError.body")}</p>
          </div>
        )}
      </div>

      <div className="flex justify-center md:col-start-1 md:row-span-4 md:row-start-1">
        {leaf ? (
          <CalendarLeaf leaf={leaf} torn={torn} />
        ) : (
          <div className={cn("h-72 w-full max-w-72 rounded-lg", failed ? "border border-dashed border-border" : "skeleton")} />
        )}
      </div>

      <div className="space-y-3 md:col-start-2 md:row-start-3">
        {sw && action()}
        {!sw && failed && (
          <Button size="lg" variant="outline" className="w-full sm:w-auto" onClick={onRetry}>
            {t("loadError.cta")}
          </Button>
        )}
        {sw && canCheckIn && (
          <p className="text-sm text-text-muted">
            {t("lastCheckin", { time: formatRelativeDate(sw.last_checkin_at) })}
            {loginCountsAsCheckin && <> · {t("card.loginCounts")}</>}
          </p>
        )}
      </div>
    </section>
  );
}

function SectionHeading({ title, count, href }: { title: string; count?: number; href?: string }) {
  const t = useTranslations("dashboard");
  return (
    <div className="mb-3 flex min-h-9 items-center justify-between gap-4">
      <h2 className="text-lg font-bold text-text-primary">
        {title}
        {!!count && <span className="ml-2 font-medium tabular-nums text-text-muted">{count}</span>}
      </h2>
      {href && (
        <Link href={href} className="inline-flex items-center gap-1 py-1.5 text-sm font-semibold text-primary hover:underline">
          {t("recent.viewAll")} <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      )}
    </div>
  );
}

const listClass = "divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface";

const SETUP_LINKS = { vault: "/vaults", beneficiary: "/beneficiaries", access: "/vaults", switch: "/settings" } as const;
type SetupStep = keyof typeof SETUP_LINKS;

function TodoList({ setup }: { setup: Record<SetupStep, boolean> }) {
  const t = useTranslations("dashboard");
  const { user } = useAuthStore();
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      setDismissed(new Set(JSON.parse(localStorage.getItem("dearones_nudge_dismissed") ?? "[]")));
    } catch { /* ignore */ }
  }, []);

  const dismiss = (key: string) => {
    setDismissed((prev) => {
      const next = new Set(prev).add(key);
      localStorage.setItem("dearones_nudge_dismissed", JSON.stringify([...next]));
      return next;
    });
  };

  const steps = Object.keys(SETUP_LINKS) as SetupStep[];
  const setupDone = steps.every((step) => setup[step]);
  const nudges = [
    { key: "recovery_key", text: "recoveryKey", icon: KeyRound, needed: !!user && !user.has_recovery_key },
    { key: "mfa", text: "mfa", icon: ShieldCheck, needed: !!user && !user.mfa_enabled },
  ] as const;
  const openNudges = nudges.filter((n) => n.needed && !dismissed.has(n.key));

  if (setupDone && openNudges.length === 0) return null;

  return (
    <section>
      <SectionHeading title={t("todo")} />
      <ul className={listClass}>
        {!setupDone && steps.map((step) => (
          <TodoRow
            key={step}
            icon={setup[step]
              ? <CheckCircle2 className="h-5 w-5 text-success" aria-hidden />
              : <Circle className="h-5 w-5 text-text-muted" aria-hidden />}
            title={t(`steps.${step}.label`)}
            done={setup[step]}
            href={SETUP_LINKS[step]}
            cta={t(`steps.${step}.cta`)}
          />
        ))}
        {openNudges.map(({ key, text, icon: Icon }) => (
          <TodoRow
            key={key}
            icon={<Icon className="h-5 w-5 text-accent-700" aria-hidden />}
            title={t(`nudges.${text}.title`)}
            body={t(`nudges.${text}.body`)}
            href="/settings#security"
            cta={t(`nudges.${text}.cta`)}
            onDismiss={() => dismiss(key)}
          />
        ))}
      </ul>
    </section>
  );
}

function TodoRow({
  icon,
  title,
  body,
  done,
  href,
  cta,
  onDismiss,
}: {
  icon: ReactNode;
  title: string;
  body?: string;
  done?: boolean;
  href: string;
  cta: string;
  onDismiss?: () => void;
}) {
  const t = useTranslations("dashboard");
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:flex-nowrap">
      <span className={cn("flex-shrink-0", body && "self-start pt-0.5")}>{icon}</span>
      <div className="min-w-0 flex-1 basis-48">
        <p className={cn("text-sm", done ? "text-text-muted" : "font-semibold text-text-primary")}>
          {title}
          {done && <span className="sr-only"> ({t("done")})</span>}
        </p>
        {body && <p className="mt-0.5 max-w-prose text-sm text-text-secondary">{body}</p>}
      </div>
      {!done && (
        <div className="ml-8 flex items-center gap-1 sm:ml-0">
          <Button asChild size="sm" variant="outline">
            <Link href={href}>{cta}</Link>
          </Button>
          {onDismiss && (
            <Button size="icon" variant="ghost" className="h-9 w-9" onClick={onDismiss} aria-label={t("dismissItem", { title })}>
              <X className="h-4 w-4" aria-hidden />
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2" aria-hidden>
      <div className="skeleton h-14" />
      <div className="skeleton h-14" />
    </div>
  );
}

function EmptyList({ text, href, cta }: { text: string; href: string; cta: string }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed border-border p-5">
      <p className="text-sm text-text-secondary">{text}</p>
      <Button asChild size="sm">
        <Link href={href}>
          <Plus className="h-4 w-4" aria-hidden />
          {cta}
        </Link>
      </Button>
    </div>
  );
}

function VaultList({ vaults }: { vaults?: Vault[] }) {
  const t = useTranslations("dashboard");
  return (
    <section className="min-w-0">
      <SectionHeading title={t("recent.title")} count={vaults?.length} href={vaults?.length ? "/vaults" : undefined} />
      {!vaults && <ListSkeleton />}
      {vaults?.length === 0 && <EmptyList text={t("empty.body")} href="/vaults" cta={t("empty.cta")} />}
      {!!vaults?.length && (
        <ul className={listClass}>
          {vaults.slice(0, LIST_LIMIT).map((vault) => (
            <li key={vault.id}>
              <Link href={`/vaults/${vault.id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-muted">
                <VaultIcon className="h-5 w-5 flex-shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-text-primary">{vault.name}</span>
                  {vault.description && <span className="block truncate text-sm text-text-muted">{vault.description}</span>}
                </span>
                <ChevronRight className="h-4 w-4 flex-shrink-0 text-text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BeneficiaryList({ beneficiaries }: { beneficiaries?: Beneficiary[] }) {
  const t = useTranslations("dashboard");
  return (
    <section className="min-w-0">
      <SectionHeading title={t("people.title")} count={beneficiaries?.length} href={beneficiaries?.length ? "/contacts" : undefined} />
      {!beneficiaries && <ListSkeleton />}
      {beneficiaries?.length === 0 && (
        <EmptyList text={t("people.empty")} href="/contacts" cta={t("steps.beneficiary.cta")} />
      )}
      {!!beneficiaries?.length && (
        <ul className={listClass}>
          {beneficiaries.slice(0, LIST_LIMIT).map((person) => (
            <li key={person.id} className="flex items-center justify-between gap-3 px-4 py-3.5">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-text-primary">{person.name}</span>
                {person.relationship && <span className="block truncate text-sm text-text-muted">{person.relationship}</span>}
              </span>
              <span className={cn("flex-shrink-0 text-sm", person.email_confirmed ? "text-success-700" : "text-accent-700")}>
                {person.email_confirmed ? t("people.confirmed") : t("people.waiting")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
