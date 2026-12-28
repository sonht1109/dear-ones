"use client";

import { DEFAULT_APP_NAME } from "@/lib/brand";
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useFormat } from "@/i18n/use-format";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Fingerprint,
  PauseCircle,
  PlayCircle,
  AlertTriangle,
  Shield,
  Bell,
  User,
  Clock,
  Monitor,
  Trash2,
  KeyRound,
  Copy,
  Eye,
  EyeOff,
  Pencil,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { startRegistration } from "@simplewebauthn/browser";
import QRCode from "qrcode";
import { api, APIError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input, PasswordInput, PasswordStrengthMeter, NumberInput } from "@/components/ui/input";
import {
  getMEK,
  storeMEK,
  currentAuthKey,
  derivePasswordKeys,
  wrapMEK,
  getCryptoSession,
  storeCryptoSession,
  generateRecoveryMnemonic,
  validateRecoveryMnemonic,
  wrapMEKWithRecoveryKey,
} from "@/lib/crypto";
import type { Argon2Params, Passkey } from "@/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toaster";
import { useAuthStore } from "@/store/auth";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import type { SwitchSettings } from "@/types";

type Translate = ReturnType<typeof useTranslations<"settings">>;

export default function SettingsPage() {
  const t = useTranslations("settings");

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">{t("title")}</h1>
        <p className="text-sm text-text-secondary mt-1">
          {t("subtitle")}
        </p>
      </div>

      <SwitchSection />
      <AccountSection />
      <SecuritySection />
      <SessionsSection />
    </div>
  );
}

// ---- Switch section ----
function SwitchSection() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const { formatDate, formatDateTime, formatRelativeDate: formatRelative, formatDeadlineCountdown } = useFormat();
  const queryClient = useQueryClient();
  const [showPauseForm, setShowPauseForm] = useState(false);
  const [showUpdateForm, setShowUpdateForm] = useState(false);

  const { data: sw, isLoading } = useQuery({
    queryKey: ["switch"],
    queryFn: () => api.getSwitch() as Promise<SwitchSettings>,
  });

  const { data: branding } = useQuery({ queryKey: ["branding"], queryFn: () => api.getBranding(), staleTime: Infinity });
  const loginCountsAsCheckin = branding?.login_counts_as_checkin !== "false";

  const testMutation = useMutation({
    mutationFn: () => api.runSwitchTest(),
    onSuccess: () => {
      toast({ title: t("switch.testSent"), variant: "success" });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("switch.testFailed"), variant: "destructive" });
    },
  });

  const checkInMutation = useMutation({
    mutationFn: () => api.checkIn(),
    onSuccess: () => {
      toast({ title: t("switch.checkedIn"), variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["switch"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("switch.checkInFailed"), variant: "destructive" });
    },
  });

  const abortMutation = useMutation({
    mutationFn: () => api.abortTrigger(),
    onSuccess: () => {
      toast({ title: t("switch.aborted"), variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["switch"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("switch.abortFailed"), variant: "destructive" });
    },
  });

  const revokeDeliveriesMutation = useMutation({
    mutationFn: () => api.revokeDeliveries(),
    onSuccess: (data) => {
      const n = data.revoked;
      toast({
        title: n > 0
          ? t("switch.revoked", { count: n })
          : t("switch.nothingToRevoke"),
        variant: "success",
      });
      queryClient.invalidateQueries({ queryKey: ["switch"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("switch.revokeFailed"), variant: "destructive" });
    },
  });

  const resumeMutation = useMutation({
    mutationFn: () => api.resumeSwitch(),
    onSuccess: () => {
      toast({ title: t("switch.resumed"), variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["switch"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("switch.resumeFailed"), variant: "destructive" });
    },
  });

  const activateMutation = useMutation({
    mutationFn: () => api.updateSwitch({ is_active: true }),
    onSuccess: () => {
      toast({ title: t("switch.activated"), variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["switch"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("switch.activateFailed"), variant: "destructive" });
    },
  });

  if (isLoading || !sw) {
    return <div className="h-40 rounded-xl skeleton" />;
  }

  const statusConfig = {
    active: {
      icon: <CheckCircle2 className="h-5 w-5 text-success-600" />,
      label: t("switch.status.active"),
      color: "text-success-600",
      bg: "bg-success-50",
    },
    paused: {
      icon: <PauseCircle className="h-5 w-5 text-text-muted" />,
      label: t("switch.status.paused"),
      color: "text-text-muted",
      bg: "bg-surface-muted",
    },
    triggered: {
      icon: <AlertTriangle className="h-5 w-5 text-destructive" />,
      label: t("switch.status.triggered"),
      color: "text-destructive",
      bg: "bg-destructive-50",
    },
    inactive: {
      icon: <Clock className="h-5 w-5 text-text-muted" />,
      label: t("switch.status.inactive"),
      color: "text-text-muted",
      bg: "bg-surface-muted",
    },
    delivered: {
      icon: <CheckCircle2 className="h-5 w-5 text-text-muted" />,
      label: t("switch.status.delivered"),
      color: "text-text-muted",
      bg: "bg-surface-muted",
    },
  };

  const sc = statusConfig[sw.status as keyof typeof statusConfig] ?? statusConfig.inactive;

  return (
    <section>
      <h2 className="text-base font-semibold text-text-primary mb-3 flex items-center gap-2">
        <Bell className="h-4 w-4" />
        {t("switch.title")}
      </h2>

      <Card>
        <CardContent className="pt-5 space-y-5">
          {/* Status row */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {sc.icon}
              <span className={`text-sm font-medium ${sc.color}`}>{sc.label}</span>
            </div>

            {sw.status === "active" && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowPauseForm(true)}
                  className="gap-1.5"
                >
                  <PauseCircle className="h-3.5 w-3.5" /> {t("switch.pause")}
                </Button>
                <Button
                  size="sm"
                  loading={checkInMutation.isPending}
                  onClick={() => checkInMutation.mutate()}
                  className="gap-1.5"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> {t("switch.checkIn")}
                </Button>
              </div>
            )}

            {sw.status === "triggered" && (() => {
              const abortWindowOpen = sw.abort_deadline ? new Date(sw.abort_deadline) > new Date() : false;
              return abortWindowOpen ? (
                <Button
                  size="sm"
                  variant="destructive"
                  loading={abortMutation.isPending}
                  onClick={() => {
                    if (window.confirm(t("switch.abortConfirm"))) {
                      abortMutation.mutate();
                    }
                  }}
                  className="gap-1.5"
                >
                  <PlayCircle className="h-3.5 w-3.5" /> {t("switch.stopDelivery")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  loading={revokeDeliveriesMutation.isPending}
                  onClick={() => {
                    if (window.confirm(t("switch.revokeConfirm"))) {
                      revokeDeliveriesMutation.mutate();
                    }
                  }}
                  className="gap-1.5 border-destructive/40 text-destructive hover:bg-destructive-50"
                >
                  {t("switch.revokeReset")}
                </Button>
              );
            })()}

            {sw.status === "delivered" && (
              <Button
                size="sm"
                variant="outline"
                loading={revokeDeliveriesMutation.isPending}
                onClick={() => {
                  if (window.confirm(t("switch.revokeConfirm"))) {
                    revokeDeliveriesMutation.mutate();
                  }
                }}
                className="gap-1.5 border-destructive/40 text-destructive hover:bg-destructive-50"
              >
                {t("switch.revokeReset")}
              </Button>
            )}

            {sw.status === "paused" && (
              <Button
                size="sm"
                variant="outline"
                loading={resumeMutation.isPending}
                onClick={() => resumeMutation.mutate()}
                className="gap-1.5"
              >
                <PlayCircle className="h-3.5 w-3.5" /> {t("switch.resume")}
              </Button>
            )}

            {sw.status === "inactive" && (
              <Button
                size="sm"
                loading={activateMutation.isPending}
                onClick={() => activateMutation.mutate()}
                className="gap-1.5"
              >
                <PlayCircle className="h-3.5 w-3.5" /> {t("switch.activate")}
              </Button>
            )}
          </div>

          {/* Timeline info */}
          {sw.status === "active" && sw.next_checkin_deadline && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-x-8 gap-y-1">
                <InfoRow label={t("switch.nextDue")} value={formatDeadlineCountdown(sw.next_checkin_deadline)} />
                <InfoRow label={t("switch.lastCheckIn")} value={sw.last_checkin_at ? formatRelative(sw.last_checkin_at) : tc("time.never")} />
              </div>
              {loginCountsAsCheckin && (
                <p className="text-xs text-text-muted">
                  {t("switch.loginTip")}
                </p>
              )}
            </div>
          )}

          {sw.status === "triggered" && sw.abort_deadline && (
            <div className="p-3 rounded-lg bg-destructive-50 border border-destructive/20">
              <p className="text-sm text-destructive-700">
                {t.rich("switch.abortNotice", {
                  b: (c) => <strong>{c}</strong>,
                  date: formatDateTime(sw.abort_deadline),
                })}
              </p>
            </div>
          )}

          {sw.status === "paused" && sw.paused_until && (
            <InfoRow label={t("switch.resumes")} value={formatDate(sw.paused_until)} />
          )}

          {/* Pause form */}
          {showPauseForm && (
            <PauseForm
              onDone={() => {
                setShowPauseForm(false);
                queryClient.invalidateQueries({ queryKey: ["switch"] });
              }}
              onCancel={() => setShowPauseForm(false)}
            />
          )}

          <div className="border-t border-border pt-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-medium text-text-primary">{t("switch.timingTitle")}</h3>
              <Button
                size="sm"
                variant={showUpdateForm ? "ghost" : "outline"}
                onClick={() => setShowUpdateForm((v) => !v)}
              >
                {showUpdateForm ? tc("cancel") : tc("edit")}
              </Button>
            </div>

            {showUpdateForm ? (
              <SwitchUpdateForm
                sw={sw}
                onDone={() => {
                  setShowUpdateForm(false);
                  queryClient.invalidateQueries({ queryKey: ["switch"] });
                }}
              />
            ) : (
              <SwitchTimingDisplay sw={sw} />
            )}
          </div>

          {(sw.status === "active" || sw.status === "paused" || sw.status === "inactive") && (
            <div className="border-t border-border pt-4 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-text-primary">{t("switch.testTitle")}</p>
                  <p className="text-xs text-text-muted mt-0.5">
                    {t("switch.testHelp")}
                  </p>
                  <p className="text-xs text-text-muted mt-1">
                    {t("switch.testScope")}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-shrink-0"
                  loading={testMutation.isPending}
                  onClick={() => {
                    if (window.confirm(t("switch.testConfirm"))) {
                      testMutation.mutate();
                    }
                  }}
                >
                  {t("switch.runTest")}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

function SwitchTimingDisplay({ sw }: { sw: SwitchSettings }) {
  const t = useTranslations("settings");
  const { formatHour } = useFormat();
  const { user } = useAuthStore();
  const tzLabel = user?.timezone ? ` (${user.timezone})` : "";
  const rows = [
    { label: t("timing.interval"), value: t("timing.every", { count: sw.check_in_interval_days }) },
    { label: t("timing.preferredTime"), value: sw.preferred_checkin_hour !== null && sw.preferred_checkin_hour !== undefined ? `${formatHour(sw.preferred_checkin_hour)}${tzLabel}` : t("timing.notSet") },
    { label: t("timing.firstReminder"), value: t("timing.daysBefore", { count: sw.reminder1_days_before }) },
    { label: t("timing.secondReminder"), value: t("timing.hoursBefore", { count: sw.reminder2_hours_before }) },
    { label: t("timing.finalWarning"), value: t("timing.hoursBefore", { count: sw.final_warning_hours_before }) },
    { label: t("timing.abortWindow"), value: t("timing.hoursAfter", { count: sw.abort_window_hours }) },
  ];

  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <InfoRow key={r.label} label={r.label} value={r.value} />
      ))}
    </div>
  );
}

const makeSwitchUpdateSchema = (t: Translate) => z.object({
  check_in_interval_days: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(365, t("form.tooBig", { max: 365 })),
  reminder1_days_before: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(30, t("form.tooBig", { max: 30 })),
  reminder2_hours_before: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(72, t("form.tooBig", { max: 72 })),
  final_warning_hours_before: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(24, t("form.tooBig", { max: 24 })),
  abort_window_hours: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(72, t("form.tooBig", { max: 72 })),
});

function SwitchUpdateForm({ sw, onDone }: { sw: SwitchSettings; onDone: () => void }) {
  const t = useTranslations("settings");
  const { formatHour } = useFormat();
  const switchUpdateSchema = makeSwitchUpdateSchema(t);
  const [preferredHour, setPreferredHour] = useState<string>(
    sw.preferred_checkin_hour !== null && sw.preferred_checkin_hour !== undefined
      ? String(sw.preferred_checkin_hour)
      : ""
  );

  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(switchUpdateSchema),
    defaultValues: {
      check_in_interval_days: sw.check_in_interval_days,
      reminder1_days_before: sw.reminder1_days_before,
      reminder2_hours_before: sw.reminder2_hours_before,
      final_warning_hours_before: sw.final_warning_hours_before,
      abort_window_hours: sw.abort_window_hours,
    },
  });

  const mutation = useMutation({
    mutationFn: (data: z.infer<typeof switchUpdateSchema>) => {
      const hourPayload = preferredHour !== ""
        ? { preferred_checkin_hour: Number(preferredHour) }
        : { clear_preferred_hour: true };
      return api.updateSwitch({
        ...data,
        ...hourPayload,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    },
    onSuccess: () => {
      toast({ title: t("form.saved"), variant: "success" });
      onDone();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("form.saveFailed"), variant: "destructive" });
    },
  });

  const hourOptions = Array.from({ length: 24 }, (_, i) => ({ value: String(i), label: formatHour(i) }));

  return (
    <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <NumberInput
          label={t("form.interval")}
          hint="1–365"
          suggestions={[1, 2, 3, 5, 7, 10, 14, 21, 30, 60, 90, 180, 365]}
          error={errors.check_in_interval_days?.message}
          {...register("check_in_interval_days")}
        />
        <div className="space-y-1">
          <label className="text-xs font-medium text-text-secondary">{t("timing.preferredTime")}</label>
          <select
            value={preferredHour}
            onChange={(e) => setPreferredHour(e.target.value)}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/50"
          >
            <option value="">{t("form.anyTime")}</option>
            {hourOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <p className="text-xs text-text-muted">{t("form.hourHelp")}</p>
        </div>
        <NumberInput
          label={t("form.firstReminder")}
          hint="1–30"
          suggestions={[1, 2, 3, 5, 7, 10, 14, 21, 30]}
          error={errors.reminder1_days_before?.message}
          {...register("reminder1_days_before")}
        />
        <NumberInput
          label={t("form.secondReminder")}
          hint="1–72"
          suggestions={[1, 2, 4, 6, 12, 24, 48, 72]}
          error={errors.reminder2_hours_before?.message}
          {...register("reminder2_hours_before")}
        />
        <NumberInput
          label={t("form.finalWarning")}
          hint="1–24"
          suggestions={[1, 2, 4, 6, 12, 24]}
          error={errors.final_warning_hours_before?.message}
          {...register("final_warning_hours_before")}
        />
        <NumberInput
          label={t("form.abortWindow")}
          hint="0–72"
          suggestions={[0, 1, 2, 4, 6, 12, 24, 48, 72]}
          error={errors.abort_window_hours?.message}
          {...register("abort_window_hours")}
        />
      </div>
      <div className="flex justify-end">
        <Button type="submit" size="sm" loading={mutation.isPending}>
          {t("form.save")}
        </Button>
      </div>
    </form>
  );
}

const pauseSchema = z.object({
  resume_at: z.string().optional(),
});

function PauseForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const { register, handleSubmit } = useForm({ resolver: zodResolver(pauseSchema) });

  const mutation = useMutation({
    mutationFn: (data: { resume_at?: string }) =>
      api.pauseSwitch(data.resume_at ? { resume_at: new Date(data.resume_at).toISOString() } : {}),
    onSuccess: () => {
      toast({ title: t("pause.paused"), variant: "default" });
      onDone();
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("pause.failed"), variant: "destructive" });
    },
  });

  return (
    <div className="p-3 rounded-lg border border-border bg-surface-muted space-y-3">
      <p className="text-sm text-text-primary font-medium">{t("pause.title")}</p>
      <p className="text-xs text-text-secondary">
        {t("pause.help")}
      </p>
      <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-3">
        <Input
          label={t("pause.resumeDate")}
          type="datetime-local"
          hint={t("pause.resumeHint")}
          {...register("resume_at")}
        />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {tc("cancel")}
          </Button>
          <Button type="submit" size="sm" variant="warning" loading={mutation.isPending}>
            {t("pause.title")}
          </Button>
        </div>
      </form>
    </div>
  );
}

// ---- Account section ----
const makeAccountSchema = (t: Translate, tc: ReturnType<typeof useTranslations<"common">>) => z.object({
  display_name: z.string().min(1, tc("nameRequired")).max(100, t("account.nameTooLong", { max: 100 })),
});

function AccountSection() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const { user } = useAuthStore();
  const [editingName, setEditingName] = useState(false);
  const [editingEmail, setEditingEmail] = useState(false);

  const { register, handleSubmit, formState: { errors } } = useForm({
    resolver: zodResolver(makeAccountSchema(t, tc)),
    defaultValues: { display_name: user?.display_name ?? "" },
  });

  const mutation = useMutation({
    mutationFn: (data: { display_name: string }) => api.updateMe(data),
    onSuccess: () => {
      toast({ title: t("account.nameUpdated"), variant: "success" });
      setEditingName(false);
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("account.updateFailed"), variant: "destructive" });
    },
  });

  return (
    <section>
      <h2 className="text-base font-semibold text-text-primary mb-3 flex items-center gap-2">
        <User className="h-4 w-4" />
        {t("account.title")}
      </h2>
      <Card>
        <CardContent className="pt-5 space-y-4">
          {/* Name row */}
          {editingName ? (
            <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-3">
              <Input label={t("account.yourName")} error={errors.display_name?.message} {...register("display_name")} />
              <div className="flex gap-2 justify-end">
                <Button type="button" variant="ghost" size="sm" onClick={() => setEditingName(false)}>
                  {tc("cancel")}
                </Button>
                <Button type="submit" size="sm" loading={mutation.isPending}>
                  {tc("save")}
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-text-muted">{tc("name")}</p>
                <p className="text-sm text-text-primary mt-0.5">{user?.display_name ?? "—"}</p>
              </div>
              <Button size="sm" variant="outline" className="flex-shrink-0" onClick={() => { setEditingEmail(false); setEditingName(true); }}>
                {tc("edit")}
              </Button>
            </div>
          )}

          {/* Language row */}
          <div className="border-t border-border pt-4">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-xs text-text-muted">{tc("language")}</p>
                <p className="text-sm text-text-primary mt-0.5">{t("account.languageHelp")}</p>
              </div>
              <LanguageSwitcher className="flex-shrink-0" />
            </div>
          </div>

          {/* Email row */}
          <div className="border-t border-border pt-4">
            <ChangeEmailForm
              expanded={editingEmail}
              onExpand={() => { setEditingName(false); setEditingEmail(true); }}
              onCollapse={() => setEditingEmail(false)}
            />
          </div>

          {/* Export row */}
          <div className="border-t border-border pt-4">
            <ExportAccountRow />
          </div>

          <div className="border-t border-border pt-4">
            <DeleteAccountRow />
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

// ---- Export Account Row ----
function ExportAccountRow() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const [loading, setLoading] = useState(false);

  const handleExport = async () => {
    setLoading(true);
    try {
      const { blob, filename } = await api.exportAccount();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("account.exportFailed"), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex items-center justify-between">
      <div>
        <p className="text-sm font-medium text-text-primary">{t("account.exportTitle")}</p>
        <p className="text-xs text-text-muted mt-0.5">{t("account.exportHelp")}</p>
      </div>
      <Button size="sm" variant="outline" loading={loading} onClick={handleExport}>
        {tc("files.download")}
      </Button>
    </div>
  );
}

// ---- Delete Account Row ----
function DeleteAccountRow() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const { user, logout } = useAuthStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

  const mutation = useMutation({
    mutationFn: async () => api.deleteAccount(await currentAuthKey(password), code.trim()),
    onSuccess: () => {
      logout();
      toast({ title: t("account.deleted"), variant: "success" });
      router.replace("/login");
    },
    onError: (err) => {
      toast({ title: err instanceof Error ? err.message : t("account.deleteFailed"), variant: "destructive" });
    },
  });

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-text-primary">{t("account.deleteTitle")}</p>
          <p className="text-xs text-text-muted mt-0.5">{t("account.deleteHelp")}</p>
        </div>
        <Button
          size="sm"
          variant={open ? "ghost" : "outline"}
          onClick={() => { setOpen((v) => !v); setPassword(""); setCode(""); }}
        >
          {open ? tc("cancel") : tc("delete")}
        </Button>
      </div>
      {open && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}
        >
          <p className="text-sm text-destructive">
            {t("account.deleteWarning")}
          </p>
          <PasswordInput
            label={t("currentPassword")}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {user?.mfa_enabled && (
            <Input
              label={t("account.codeLabel")}
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              variant="destructive"
              loading={mutation.isPending}
              disabled={!password || (user?.mfa_enabled && !code.trim())}
            >
              {t("account.deleteButton")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

// ---- Security section ----
function SecuritySection() {
  const t = useTranslations("settings");

  return (
    <section>
      <h2 className="text-base font-semibold text-text-primary mb-3 flex items-center gap-2">
        <Shield className="h-4 w-4" />
        {t("security")}
      </h2>
      <Card>
        <CardContent className="pt-5 space-y-3">
          <InactivityTimeoutSetting />
          <div className="border-t border-border pt-3">
            <ChangePasswordForm />
          </div>
          <div className="border-t border-border pt-3">
            <MFASection />
          </div>
          <div className="border-t border-border pt-3">
            <PasskeysSection />
          </div>
          <div className="border-t border-border pt-3">
            <RecoveryKeySection />
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

// ---- Shared helpers ----
// ---- MFA Section ----

type MFAStep = "idle" | "setup" | "verify" | "backup-codes";

function MFASection() {
  const t = useTranslations("settings");
  const { user, accessToken, setAuth } = useAuthStore();
  const [step, setStep] = useState<MFAStep>("idle");
  const [setupData, setSetupData] = useState<{ secret: string; otp_url: string; backup_codes: string[] } | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const setupMutation = useMutation({
    mutationFn: () => api.setupMFA(),
    onSuccess: async (data) => {
      setSetupData(data);
      // The secret must not leave this browser, so do not use a QR code website.
      setQrDataUrl(await QRCode.toDataURL(data.otp_url, { width: 200, margin: 2 }).catch(() => null));
      setStep("setup");
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("mfa.startFailed"), variant: "destructive" });
    },
  });

  const verifyMutation = useMutation({
    mutationFn: (code: string) =>
      api.verifyMFA({ secret: setupData!.secret, code, backup_codes: setupData!.backup_codes }),
    onSuccess: () => {
      setStep("backup-codes");
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("mfa.invalidRetry"), variant: "destructive" });
    },
  });

  const disableMutation = useMutation({
    mutationFn: (code: string) => api.disableMFA(code),
    onSuccess: () => {
      toast({ title: t("mfa.disabled"), variant: "default" });
      if (user) setAuth({ ...user, mfa_enabled: false }, accessToken ?? "");
      setStep("idle");
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("mfa.invalid"), variant: "destructive" });
    },
  });

  const isMFAEnabled = user?.mfa_enabled;

  if (step === "setup" && setupData) {
    return <MFASetupStep
      otpUrl={setupData.otp_url}
      secret={setupData.secret}
      qrDataUrl={qrDataUrl}
      onVerify={(code) => verifyMutation.mutate(code)}
      isLoading={verifyMutation.isPending}
      onCancel={() => setStep("idle")}
    />;
  }

  if (step === "backup-codes" && setupData) {
    return <MFABackupCodesStep
      backupCodes={setupData.backup_codes}
      onDone={() => {
        if (user) setAuth({ ...user, mfa_enabled: true }, accessToken ?? "");
        setStep("idle");
        toast({ title: t("mfa.enabled"), variant: "success" });
      }}
    />;
  }

  if (step === "verify" && isMFAEnabled) {
    return <MFADisableStep
      onDisable={(code) => disableMutation.mutate(code)}
      isLoading={disableMutation.isPending}
      onCancel={() => setStep("idle")}
    />;
  }

  return (
    <div className="flex items-center justify-between">
      <div>
        <p className="text-sm font-medium text-text-primary">{t("mfa.title")}</p>
        <p className="text-xs text-text-muted">
          {isMFAEnabled ? t("mfa.enabledHelp") : t("mfa.disabledHelp")}
        </p>
      </div>
      {isMFAEnabled ? (
        <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive-50 hover:border-destructive/30" onClick={() => setStep("verify")}>
          {t("mfa.disable")}
        </Button>
      ) : (
        <Button size="sm" variant="outline" loading={setupMutation.isPending} onClick={() => setupMutation.mutate()}>
          {t("setUp")}
        </Button>
      )}
    </div>
  );
}

function MFASetupStep({
  secret, qrDataUrl, onVerify, isLoading, onCancel,
}: {
  otpUrl: string;
  secret: string;
  qrDataUrl: string | null;
  onVerify: (code: string) => void;
  isLoading: boolean;
  onCancel: () => void;
}) {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const [code, setCode] = useState("");

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium text-text-primary">{t("mfa.setupTitle")}</p>
        <p className="text-xs text-text-muted mt-0.5">{t("mfa.scan")}</p>
      </div>
      <div className="flex flex-col items-center gap-3">
        {qrDataUrl && (
          <img src={qrDataUrl} alt={t("mfa.qrAlt")} className="rounded-lg border border-border w-[180px] h-[180px]" />
        )}
        <div className="text-center">
          <p className="text-xs text-text-muted mb-1">{t("mfa.manual")}</p>
          <code className="text-xs bg-surface-muted px-3 py-1.5 rounded font-mono tracking-widest">{secret}</code>
        </div>
      </div>
      <div className="space-y-2">
        <p className="text-xs text-text-secondary">{t("mfa.enterCode")}</p>
        <div className="flex gap-2">
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="flex-1 px-3 py-2 text-sm rounded-md border border-border bg-surface focus:outline-none focus:ring-2 focus:ring-primary/50 font-mono tracking-widest text-center"
          />
          <Button onClick={() => onVerify(code)} loading={isLoading} disabled={code.length !== 6}>
            {t("mfa.verify")}
          </Button>
        </div>
      </div>
      <button onClick={onCancel} className="text-xs text-text-muted hover:text-text-secondary underline underline-offset-2">
        {tc("cancel")}
      </button>
    </div>
  );
}

function MFABackupCodesStep({ backupCodes, onDone }: { backupCodes: string[]; onDone: () => void }) {
  const t = useTranslations("settings");

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-medium text-text-primary">{t("mfa.saveCodes")}</p>
        <p className="text-xs text-text-muted mt-0.5">{t("mfa.saveCodesHelp")}</p>
      </div>
      <div className="grid grid-cols-2 gap-1.5 bg-surface-muted rounded-lg p-3">
        {backupCodes.map((code) => (
          <code key={code} className="text-xs font-mono text-text-primary text-center py-0.5">{code}</code>
        ))}
      </div>
      <Button onClick={onDone} className="w-full">{t("mfa.savedCodes")}</Button>
    </div>
  );
}

function MFADisableStep({ onDisable, isLoading, onCancel }: { onDisable: (code: string) => void; isLoading: boolean; onCancel: () => void }) {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const [code, setCode] = useState("");

  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-medium text-text-primary">{t("mfa.disableTitle")}</p>
        <p className="text-xs text-text-muted mt-0.5">{t("mfa.disableHelp")}</p>
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={10}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="flex-1 px-3 py-2 text-sm rounded-md border border-border bg-surface focus:outline-none focus:ring-2 focus:ring-primary/50 font-mono tracking-widest text-center"
        />
        <Button variant="destructive" onClick={() => onDisable(code)} loading={isLoading} disabled={code.length < 6}>
          {t("mfa.disable")}
        </Button>
      </div>
      <button onClick={onCancel} className="text-xs text-text-muted hover:text-text-secondary underline underline-offset-2">
        {tc("cancel")}
      </button>
    </div>
  );
}

// ---- Inactivity Timeout Setting ----
const INACTIVITY_OPTIONS = [
  { value: "never",    label: "timeout.never" },
  { value: "300000",   label: "timeout.minutes5" },
  { value: "900000",   label: "timeout.minutes15" },
  { value: "1800000",  label: "timeout.minutes30" },
  { value: "3600000",  label: "timeout.hour1" },
] as const;

const INACTIVITY_KEY = "dearones_inactivity_ms";

function InactivityTimeoutSetting() {
  const t = useTranslations("settings");
  const [value, setValue] = useState("900000");

  useEffect(() => {
    const stored = localStorage.getItem(INACTIVITY_KEY);
    if (stored) setValue(stored);
  }, []);

  const handleChange = (v: string) => {
    setValue(v);
    localStorage.setItem(INACTIVITY_KEY, v);
    toast({ title: t("timeout.updated"), variant: "success" });
  };

  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-text-primary">{t("timeout.title")}</p>
        <p className="text-xs text-text-muted mt-0.5">{t("timeout.help")}</p>
      </div>
      <select
        value={value}
        onChange={(e) => handleChange(e.target.value)}
        className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/50 flex-shrink-0"
      >
        {INACTIVITY_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{t(o.label)}</option>
        ))}
      </select>
    </div>
  );
}

// ---- Change Email Form ----
const makeChangeEmailSchema = (t: Translate) => z.object({
  new_email: z.string().email(t("email.invalid")),
  current_password: z.string().min(1, t("passwordRequired")),
});

function ChangeEmailForm({
  expanded,
  onExpand,
  onCollapse,
}: {
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
}) {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const { user } = useAuthStore();
  const [sent, setSent] = useState(false);
  const changeEmailSchema = makeChangeEmailSchema(t);

  type ChangeEmailFormValues = z.infer<typeof changeEmailSchema>;
  const { register, handleSubmit, reset, formState: { errors } } = useForm<ChangeEmailFormValues>({
    resolver: zodResolver(changeEmailSchema),
  });

  const mutation = useMutation({
    mutationFn: async (data: ChangeEmailFormValues) => {
      const session = getCryptoSession();
      if (!session) throw new Error(t("sessionExpired"));
      const { authKey } = await derivePasswordKeys(data.current_password, session.mekSalt, JSON.parse(session.argon2Params));
      return api.changeEmail(data.new_email, authKey);
    },
    onSuccess: () => {
      setSent(true);
      reset();
    },
    onError: (err) => {
      toast({ title: err instanceof Error ? err.message : t("email.failed"), variant: "destructive" });
    },
  });

  if (sent) {
    return (
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-text-muted">{tc("email")}</p>
          <p className="text-xs text-success-600 mt-0.5">{t("email.sent")}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => { setSent(false); onCollapse(); }}>{t("email.dismiss")}</Button>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-text-muted">{tc("email")}</p>
          <p className="text-sm text-text-primary mt-0.5">{user?.email ?? "—"}</p>
        </div>
        <Button size="sm" variant={expanded ? "ghost" : "outline"} className="flex-shrink-0" onClick={() => { reset(); expanded ? onCollapse() : onExpand(); }}>
          {expanded ? tc("cancel") : t("change")}
        </Button>
      </div>
      {expanded && (
        <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="mt-4 space-y-3">
          <Input
            label={t("email.newEmail")}
            type="email"
            autoComplete="email"
            error={errors.new_email?.message}
            {...register("new_email")}
          />
          <PasswordInput
            label={t("currentPassword")}
            autoComplete="current-password"
            error={errors.current_password?.message}
            {...register("current_password")}
          />
          <p className="text-xs text-text-muted">{t("email.help")}</p>
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={mutation.isPending}>
              {t("email.send")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

const makeChangePasswordSchema = (t: Translate) => z.object({
  current_password: z.string().min(1, t("passwordRequired")),
  new_password: z.string().min(12, t("password.tooShort")),
  confirm_password: z.string(),
}).refine((d) => d.new_password === d.confirm_password, {
  message: t("password.mismatch"),
  path: ["confirm_password"],
});

function ChangePasswordForm() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const changePasswordSchema = makeChangePasswordSchema(t);
  const [showForm, setShowForm] = useState(false);
  const { user } = useAuthStore();
  type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>;
  const { register, handleSubmit, reset, control, formState: { errors } } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
  });
  const newPasswordValue = useWatch({ control, name: "new_password", defaultValue: "" });

  const mutation = useMutation({
    mutationFn: async (data: ChangePasswordFormValues) => {
      const mek = getMEK();
      if (!mek) throw new Error(t("sessionExpired"));

      const session = getCryptoSession();
      if (!session) throw new Error(t("sessionExpired"));

      // The salt stays the same, so the other devices can still find it.
      const params: Argon2Params = JSON.parse(session.argon2Params);
      const currentKeys = await derivePasswordKeys(data.current_password, session.mekSalt, params);
      const newKeys = await derivePasswordKeys(data.new_password, session.mekSalt, params);

      // Re-wrap the MEK with the new KEK — vault CEK envelopes are unchanged
      const newMEKEnvelope = await wrapMEK(mek, newKeys.kek);

      await api.changePassword(currentKeys.authKey, newKeys.authKey, newMEKEnvelope);

      // Update session storage with new envelope
      storeMEK(mek);
      storeCryptoSession(newMEKEnvelope, session.mekSalt, session.argon2Params);
    },
    onSuccess: () => {
      toast({ title: t("password.updated"), variant: "success" });
      reset();
      setShowForm(false);
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : (err as Error).message ?? t("password.failed"), variant: "destructive" });
    },
  });

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-text-primary">{tc("password")}</p>
          <p className="text-xs text-text-muted">{t("password.help")}</p>
        </div>
        <Button size="sm" variant={showForm ? "ghost" : "outline"} onClick={() => { setShowForm((v) => !v); reset(); }}>
          {showForm ? tc("cancel") : t("change")}
        </Button>
      </div>
      {showForm && (
        <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="mt-4 space-y-3">
          <PasswordInput
            label={t("currentPassword")}
            autoComplete="current-password"
            error={errors.current_password?.message}
            {...register("current_password")}
          />
          <div>
            <PasswordInput
              label={t("password.newPassword")}
              autoComplete="new-password"
              error={errors.new_password?.message}
              {...register("new_password")}
            />
            <PasswordStrengthMeter value={newPasswordValue} />
          </div>
          <PasswordInput
            label={t("password.confirm")}
            autoComplete="new-password"
            error={errors.confirm_password?.message}
            {...register("confirm_password")}
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={mutation.isPending}>
              {t("password.update")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

// ---- Passkeys Section ----

function PasskeysSection() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const { formatDate, formatRelativeDate: formatRelative } = useFormat();
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [addingName, setAddingName] = useState("");
  const [password, setPassword] = useState("");
  const [adding, setAdding] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const { data: passkeys = [], isLoading } = useQuery<Passkey[]>({
    queryKey: ["passkeys"],
    queryFn: () => api.listPasskeys(),
    enabled: !!user?.mfa_enabled,
  });

  const addPasskey = async () => {
    if (!addingName.trim()) {
      toast({ title: t("passkeys.nameRequired"), variant: "destructive" });
      return;
    }
    if (!password) {
      toast({ title: t("passkeys.passwordRequired"), variant: "destructive" });
      return;
    }
    setAdding(true);
    try {
      const begun = await api.passkeyBeginRegistration(await currentAuthKey(password));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const credential = await startRegistration({ optionsJSON: begun.creation_options.publicKey as any });
      await api.passkeyFinishRegistration(begun.challenge_id, addingName.trim(), credential as unknown as Record<string, unknown>);
      setAddingName("");
      setPassword("");
      queryClient.invalidateQueries({ queryKey: ["passkeys"] });
      toast({ title: t("passkeys.added"), variant: "success" });
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") return;
      const msg = err instanceof APIError ? err.message : t("passkeys.registerFailed");
      toast({ title: msg, variant: "destructive" });
    } finally {
      setAdding(false);
    }
  };

  const renamePasskey = async (id: string) => {
    if (!renameValue.trim()) return;
    try {
      await api.renamePasskey(id, renameValue.trim());
      queryClient.invalidateQueries({ queryKey: ["passkeys"] });
      setRenamingId(null);
      toast({ title: t("passkeys.renamed"), variant: "success" });
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("passkeys.renameFailed"), variant: "destructive" });
    }
  };

  const deletePasskey = async (id: string, isLast: boolean) => {
    if (isLast && !confirm(t("passkeys.lastConfirm"))) return;
    try {
      await api.deletePasskey(id);
      queryClient.invalidateQueries({ queryKey: ["passkeys"] });
      toast({ title: t("passkeys.deleted"), variant: "default" });
    } catch (err) {
      toast({ title: err instanceof APIError ? err.message : t("passkeys.deleteFailed"), variant: "destructive" });
    }
  };

  if (!user?.mfa_enabled) {
    return (
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-text-primary flex items-center gap-1.5">
            <Fingerprint className="h-4 w-4" />
            {t("passkeys.title")}
          </p>
          <p className="text-xs text-text-muted mt-0.5">{t("passkeys.mfaFirst")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-text-primary flex items-center gap-1.5">
            <Fingerprint className="h-4 w-4" />
            {t("passkeys.title")}
          </p>
          <p className="text-xs text-text-muted mt-0.5">{t("passkeys.help")}</p>
        </div>
      </div>

      {isLoading ? (
        <p className="text-xs text-text-muted">{tc("loading")}</p>
      ) : passkeys.length > 0 ? (
        <ul className="space-y-1.5">
          {passkeys.map((pk) => (
            <li key={pk.id} className="flex items-center gap-2 rounded-lg border border-border bg-surface-muted px-3 py-2">
              {renamingId === pk.id ? (
                <>
                  <input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") renamePasskey(pk.id); if (e.key === "Escape") setRenamingId(null); }}
                    autoFocus
                    className="flex-1 text-sm bg-transparent outline-none border-b border-primary text-text-primary"
                  />
                  <Button size="sm" variant="outline" className="h-6 text-xs px-2" onClick={() => renamePasskey(pk.id)}>{tc("save")}</Button>
                  <Button size="sm" variant="ghost" className="h-6 text-xs px-2" onClick={() => setRenamingId(null)}>{tc("cancel")}</Button>
                </>
              ) : (
                <>
                  <Fingerprint className="h-3.5 w-3.5 text-text-muted flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-text-primary truncate">{pk.name}</p>
                    <p className="text-xs text-text-muted">
                      {pk.last_used_at
                        ? t("passkeys.addedAndUsed", { date: formatDate(pk.created_at), time: formatRelative(pk.last_used_at) })
                        : t("passkeys.addedOn", { date: formatDate(pk.created_at) })}
                    </p>
                  </div>
                  <button
                    onClick={() => { setRenamingId(pk.id); setRenameValue(pk.name); }}
                    className="text-text-muted hover:text-text-secondary p-1"
                    title={t("passkeys.rename")}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => deletePasskey(pk.id, passkeys.length === 1)}
                    className="text-text-muted hover:text-destructive p-1"
                    title={tc("delete")}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-text-muted">{t("passkeys.empty")}</p>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          value={addingName}
          onChange={(e) => setAddingName(e.target.value)}
          placeholder={t("passkeys.namePlaceholder")}
          className="flex-1 px-3 py-1.5 text-sm rounded-md border border-border bg-surface focus:outline-none focus:ring-2 focus:ring-primary/50 text-text-primary"
          onKeyDown={(e) => { if (e.key === "Enter") addPasskey(); }}
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("currentPassword")}
          aria-label={t("currentPassword")}
          autoComplete="current-password"
          className="flex-1 px-3 py-1.5 text-sm rounded-md border border-border bg-surface focus:outline-none focus:ring-2 focus:ring-primary/50 text-text-primary"
          onKeyDown={(e) => { if (e.key === "Enter") addPasskey(); }}
        />
        <Button size="sm" variant="outline" loading={adding} onClick={addPasskey}>
          {t("passkeys.add")}
        </Button>
      </div>
    </div>
  );
}

// ---- Recovery Key Section ----
function RecoveryKeySection() {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const { data: branding } = useQuery({ queryKey: ["branding"], queryFn: () => api.getBranding(), staleTime: Infinity });
  const appName = branding?.app_name || DEFAULT_APP_NAME;
  const [step, setStep] = useState<"idle" | "show" | "confirm" | "done">("idle");
  const [mnemonic, setMnemonic] = useState<string>("");
  const [showMnemonic, setShowMnemonic] = useState(false);
  const [confirmWord, setConfirmWord] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const { user, accessToken, setAuth } = useAuthStore();
  const [password, setPassword] = useState("");

  const words = mnemonic ? mnemonic.split(" ") : [];
  const confirmIndex = mnemonic
    ? (mnemonic.charCodeAt(0) + mnemonic.charCodeAt(4)) % 24
    : 0;
  const expectedWord = words[confirmIndex] ?? "";

  const handleGenerate = () => {
    const m = generateRecoveryMnemonic();
    setMnemonic(m);
    setShowMnemonic(false);
    setConfirmWord("");
    setStep("show");
  };

  const handleSave = async () => {
    if (confirmWord.trim().toLowerCase() !== expectedWord) {
      toast({ title: t("recovery.wrongWord", { number: confirmIndex + 1 }), variant: "destructive" });
      return;
    }
    const mek = getMEK();
    if (!mek) {
      toast({ title: t("sessionExpired"), variant: "destructive" });
      return;
    }
    setIsLoading(true);
    try {
      const envelope = await wrapMEKWithRecoveryKey(mek, mnemonic);
      await api.setRecoveryKey(envelope, user?.has_recovery_key ? await currentAuthKey(password) : undefined);
      if (user) setAuth({ ...user, has_recovery_key: true }, accessToken ?? "");
      setPassword("");
      setStep("done");
      setMnemonic("");
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : t("recovery.saveFailed"), variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  if (step === "done") {
    return (
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-text-primary flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-success-600" />
            {t("recovery.saved")}
          </p>
          <p className="text-xs text-text-muted mt-0.5">
            {t("recovery.savedHelp")}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setStep("idle")}>
          {t("recovery.rotate")}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-text-primary flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5" />
            {t("recovery.title")}
          </p>
          <p className="text-xs text-text-muted mt-0.5">
            {t("recovery.help")}
          </p>
        </div>
        {step === "idle" && (
          <Button size="sm" variant="outline" onClick={handleGenerate}>
            {t("setUp")}
          </Button>
        )}
      </div>

      {step === "show" && mnemonic && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3">
          <p className="text-xs font-medium text-amber-900">
            {t("recovery.writeDown")}
          </p>

          <div className="relative">
            <div className={`grid grid-cols-3 gap-1.5 text-xs font-mono ${!showMnemonic ? "blur-sm select-none" : ""}`}>
              {words.map((word, i) => (
                <span key={i} className="flex gap-1 items-center">
                  <span className="text-text-muted w-4 text-right shrink-0">{i + 1}.</span>
                  <span className="text-text-primary">{word}</span>
                </span>
              ))}
            </div>
            {!showMnemonic && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Button size="sm" variant="outline" onClick={() => setShowMnemonic(true)}>
                  <Eye className="h-3.5 w-3.5 mr-1" /> {t("recovery.reveal")}
                </Button>
              </div>
            )}
          </div>

          {showMnemonic && (
            <button
              onClick={() => {
                const formatted = words
                  .map((w, i) => `${String(i + 1).padStart(2, " ")}. ${w}`)
                  .join("\n");
                navigator.clipboard.writeText(`${t("recovery.copyTitle", { appName })}\n\n${formatted}`);
                toast({ title: t("recovery.copied"), variant: "success" });
              }}
              className="flex items-center gap-1 text-xs text-text-muted hover:text-text-primary"
            >
              <Copy className="h-3 w-3" /> {t("recovery.copyAll")}
            </button>
          )}

          <div className="flex gap-2 pt-1">
            <Button size="sm" variant="ghost" onClick={() => { setStep("idle"); setMnemonic(""); }}>
              {tc("cancel")}
            </Button>
            <Button size="sm" disabled={!showMnemonic} onClick={() => setStep("confirm")}>
              {t("recovery.savedWords")}
            </Button>
          </div>
        </div>
      )}

      {step === "confirm" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3">
          <p className="text-xs font-medium text-amber-900">
            {t("recovery.confirmWord", { number: confirmIndex + 1 })}
          </p>
          <input
            type="text"
            className="w-full rounded-md border border-border bg-surface text-text-primary px-3 py-1.5 text-sm font-mono
                       focus:outline-none focus:ring-2 focus:ring-ring"
            placeholder={t("recovery.wordPlaceholder", { number: confirmIndex + 1 })}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            value={confirmWord}
            onChange={(e) => setConfirmWord(e.target.value)}
          />
          {user?.has_recovery_key && (
            <PasswordInput
              label={t("recovery.passwordLabel")}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setStep("show")}>
              {tc("back")}
            </Button>
            <Button size="sm" loading={isLoading} onClick={handleSave}>
              {t("recovery.save")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Sessions section ----
function SessionsSection() {
  const t = useTranslations("settings");
  const { formatRelativeDate: formatRelative } = useFormat();
  const queryClient = useQueryClient();

  const { data: sessions, isLoading } = useQuery({
    queryKey: ["sessions"],
    queryFn: () => api.getSessions(),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => api.revokeSession(id),
    onSuccess: () => {
      toast({ title: t("sessions.revoked"), variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("sessions.revokeFailed"), variant: "destructive" });
    },
  });

  const revokeAllMutation = useMutation({
    mutationFn: () => api.revokeAllSessions(),
    onSuccess: () => {
      toast({ title: t("sessions.allRevoked"), variant: "success" });
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("sessions.revokeAllFailed"), variant: "destructive" });
    },
  });

  const otherSessionCount = sessions ? sessions.length - 1 : 0;

  return (
    <section>
      <h2 className="text-base font-semibold text-text-primary mb-3 flex items-center gap-2">
        <Monitor className="h-4 w-4" />
        {t("sessions.title")}
      </h2>
      <Card>
        <CardContent className="pt-5">
          {isLoading && <div className="h-20 rounded-lg skeleton" />}
          {!isLoading && (!sessions || sessions.length === 0) && (
            <p className="text-sm text-text-muted text-center py-4">{t("sessions.empty")}</p>
          )}
          {sessions && sessions.length > 0 && (
            <ul className="divide-y divide-border">
              {sessions.map((session) => (
                <li key={session.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text-primary truncate">
                      {session.device_info || t("sessions.unknownDevice")}
                    </p>
                    <p className="text-xs text-text-muted mt-0.5">
                      {t("sessions.lastActive", { ip: session.ip_address, time: formatRelative(session.last_used_at) })}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="flex-shrink-0 text-destructive hover:bg-destructive-50 hover:text-destructive"
                    loading={revokeMutation.isPending}
                    onClick={() => revokeMutation.mutate(session.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center justify-between mt-4">
            <p className="text-xs text-text-muted">
              {t("sessions.expiry")}
            </p>
            {otherSessionCount > 0 && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive hover:bg-destructive-50 hover:text-destructive text-xs"
                loading={revokeAllMutation.isPending}
                onClick={() => revokeAllMutation.mutate()}
              >
                {t("sessions.revokeAll")}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </section>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-4 py-1">
      <span className="text-xs text-text-muted whitespace-nowrap flex-shrink-0">{label}</span>
      <span className="text-sm text-text-primary truncate">{value}</span>
    </div>
  );
}
