"use client";

import { DEFAULT_APP_NAME } from "@/lib/brand";
import { useState, useEffect, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useFormat } from "@/i18n/use-format";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, Eye, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startRegistration } from "@simplewebauthn/browser";
import QRCode from "qrcode";
import { api, APIError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, PasswordInput, PasswordStrengthMeter, NumberInput, Select } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { UpgradeRequest, usePlan } from "@/components/plan";
import { Detail, DetailList, PageHeader, SectionHeading } from "@/components/ui/page";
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
import { toast } from "@/components/ui/toaster";
import { cn, formatBytes } from "@/lib/utils";
import { useAuthStore } from "@/store/auth";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import type { SwitchSettings } from "@/types";

type Translate = ReturnType<typeof useTranslations<"settings">>;

export default function SettingsPage() {
  const t = useTranslations("settings");

  return (
    <div className="space-y-12">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

      <SwitchSection />
      <AccountSection />
      <SecuritySection />
      <SessionsSection />
    </div>
  );
}

/** Each child is one row. A line divides the rows. */
function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <SectionHeading title={title} />
      <div className="divide-y divide-border rounded-lg border border-border bg-surface px-4 sm:px-6 [&>*]:py-5">{children}</div>
    </section>
  );
}

function SettingRow({ title, help, children }: { title: ReactNode; help?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-40">
        <h3 className="text-base font-semibold text-text-primary">{title}</h3>
        {help && <div className="mt-0.5 max-w-prose text-sm text-text-secondary [overflow-wrap:anywhere]">{help}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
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
    return <div className="skeleton h-64 rounded-lg" />;
  }

  const statuses = {
    active: { label: t("switch.status.active"), tone: "success" },
    paused: { label: t("switch.status.paused"), tone: "warning" },
    triggered: { label: t("switch.status.triggered"), tone: "danger" },
    inactive: { label: t("switch.status.inactive"), tone: "neutral" },
    delivered: { label: t("switch.status.delivered"), tone: "neutral" },
  } as const;
  const status = statuses[sw.status as keyof typeof statuses] ?? statuses.inactive;
  const abortWindowOpen = sw.status === "triggered" && !!sw.abort_deadline && new Date(sw.abort_deadline) > new Date();
  const canRevoke = sw.status === "delivered" || (sw.status === "triggered" && !abortWindowOpen);

  return (
    <SettingsGroup title={t("switch.title")}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Badge tone={status.tone} className="px-3 py-1 text-sm">{status.label}</Badge>
          <div className="flex flex-wrap gap-2">
            {sw.status === "active" && (
              <>
                {!showPauseForm && (
                  <Button variant="outline" onClick={() => setShowPauseForm(true)}>{t("switch.pause")}</Button>
                )}
                <Button loading={checkInMutation.isPending} onClick={() => checkInMutation.mutate()}>{t("switch.checkIn")}</Button>
              </>
            )}
            {abortWindowOpen && (
              <Button
                variant="destructive"
                loading={abortMutation.isPending}
                onClick={() => {
                  if (window.confirm(t("switch.abortConfirm"))) abortMutation.mutate();
                }}
              >
                {t("switch.stopDelivery")}
              </Button>
            )}
            {canRevoke && (
              <Button
                variant="destructive"
                loading={revokeDeliveriesMutation.isPending}
                onClick={() => {
                  if (window.confirm(t("switch.revokeConfirm"))) revokeDeliveriesMutation.mutate();
                }}
              >
                {t("switch.revokeReset")}
              </Button>
            )}
            {sw.status === "paused" && (
              <Button loading={resumeMutation.isPending} onClick={() => resumeMutation.mutate()}>{t("switch.resume")}</Button>
            )}
            {sw.status === "inactive" && (
              <Button loading={activateMutation.isPending} onClick={() => activateMutation.mutate()}>{t("switch.activate")}</Button>
            )}
          </div>
        </div>

        {sw.status === "active" && sw.next_checkin_deadline && (
          <div className="space-y-3">
            <DetailList>
              <Detail label={t("switch.nextDue")}>{formatDeadlineCountdown(sw.next_checkin_deadline)}</Detail>
              <Detail label={t("switch.lastCheckIn")}>{sw.last_checkin_at ? formatRelative(sw.last_checkin_at) : tc("time.never")}</Detail>
            </DetailList>
            {loginCountsAsCheckin && <p className="max-w-prose text-sm text-text-muted">{t("switch.loginTip")}</p>}
          </div>
        )}

        {sw.status === "triggered" && sw.abort_deadline && (
          <Notice tone="danger">
            <p>{t.rich("switch.abortNotice", { b: (c) => <strong>{c}</strong>, date: formatDateTime(sw.abort_deadline) })}</p>
          </Notice>
        )}

        {sw.status === "paused" && sw.paused_until && (
          <DetailList><Detail label={t("switch.resumes")}>{formatDate(sw.paused_until)}</Detail></DetailList>
        )}

        {showPauseForm && (
          <PauseForm
            onDone={() => {
              setShowPauseForm(false);
              queryClient.invalidateQueries({ queryKey: ["switch"] });
            }}
            onCancel={() => setShowPauseForm(false)}
          />
        )}
      </div>

      <div className="space-y-4">
        <SettingRow title={t("switch.timingTitle")}>
          <Button variant={showUpdateForm ? "ghost" : "outline"} onClick={() => setShowUpdateForm((v) => !v)}>
            {showUpdateForm ? tc("cancel") : tc("edit")}
          </Button>
        </SettingRow>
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
        <div className="space-y-4">
          <SettingRow title={t("switch.testTitle")} help={t("switch.testHelp")}>
            <Button
              variant="outline"
              loading={testMutation.isPending}
              onClick={() => {
                if (window.confirm(t("switch.testConfirm"))) testMutation.mutate();
              }}
            >
              {t("switch.runTest")}
            </Button>
          </SettingRow>
          <TestEmailList sw={sw} />
          <p className="max-w-prose text-sm text-text-muted">{t("switch.testNote")}</p>
        </div>
      )}
    </SettingsGroup>
  );
}

function TestEmailList({ sw }: { sw: SwitchSettings }) {
  const t = useTranslations("settings");
  const { formatHours } = useFormat();
  const emails = [
    { name: t("timing.firstReminder"), when: t("timing.hoursBefore", { time: formatHours(sw.reminder1_hours_before) }) },
    { name: t("timing.secondReminder"), when: t("timing.hoursBefore", { time: formatHours(sw.reminder2_hours_before) }) },
    { name: t("timing.finalWarning"), when: t("timing.hoursBefore", { time: formatHours(sw.final_warning_hours_before) }) },
    { name: t("switch.testMissed"), when: t("switch.testMissedWhen") },
    { name: t("switch.testStopped"), when: t("switch.testStoppedWhen", { time: formatHours(sw.abort_window_hours) }) },
  ];

  return (
    <ol className="space-y-3 text-sm sm:space-y-2.5">
      {emails.map((email, i) => (
        <li key={email.name} className="grid grid-cols-[1.5rem_1fr] sm:grid-cols-[1.5rem_13.5rem_1fr] sm:gap-x-0">
          <span className="tabular-nums text-text-muted" aria-hidden>{i + 1}.</span>
          <span className="font-medium text-text-primary">{email.name}</span>
          <span className="col-start-2 text-text-secondary sm:col-start-3 sm:pl-6">{email.when}</span>
        </li>
      ))}
    </ol>
  );
}

function SwitchTimingDisplay({ sw }: { sw: SwitchSettings }) {
  const t = useTranslations("settings");
  const { formatHour, formatHours } = useFormat();
  const { user } = useAuthStore();
  const tzLabel = user?.timezone ? ` (${user.timezone})` : "";
  const rows = [
    { label: t("timing.interval"), info: t("timing.help.interval"), value: t("timing.every", { count: sw.check_in_interval_days }) },
    { label: t("timing.preferredTime"), info: t("timing.help.preferredTime"), value: sw.preferred_checkin_hour !== null && sw.preferred_checkin_hour !== undefined ? `${formatHour(sw.preferred_checkin_hour)}${tzLabel}` : t("timing.notSet") },
    { label: t("timing.firstReminder"), info: t("timing.help.firstReminder"), value: t("timing.hoursBefore", { time: formatHours(sw.reminder1_hours_before) }) },
    { label: t("timing.secondReminder"), info: t("timing.help.secondReminder"), value: t("timing.hoursBefore", { time: formatHours(sw.reminder2_hours_before) }) },
    { label: t("timing.finalWarning"), info: t("timing.help.finalWarning"), value: t("timing.hoursBefore", { time: formatHours(sw.final_warning_hours_before) }) },
    { label: t("timing.abortWindow"), info: t("timing.help.abortWindow"), value: t("timing.hoursAfter", { time: formatHours(sw.abort_window_hours) }) },
  ];

  return (
    <DetailList>
      {rows.map((r) => <Detail key={r.label} label={r.label} info={r.info}>{r.value}</Detail>)}
    </DetailList>
  );
}

const makeSwitchUpdateSchema = (t: Translate) => z.object({
  check_in_interval_days: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(365, t("form.tooBig", { max: 365 })),
  reminder1_hours_before: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(720, t("form.tooBig", { max: 720 })),
  reminder2_hours_before: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(72, t("form.tooBig", { max: 72 })),
  final_warning_hours_before: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(24, t("form.tooBig", { max: 24 })),
  abort_window_hours: z.coerce.number().int()
    .min(1, t("form.tooSmall", { min: 1 }))
    .max(72, t("form.tooBig", { max: 72 })),
}).superRefine((v, ctx) => {
  const intervalHours = v.check_in_interval_days * 24;
  if (v.reminder1_hours_before >= intervalHours) {
    ctx.addIssue({ code: "custom", path: ["reminder1_hours_before"], message: t("form.beforeInterval", { hours: intervalHours }) });
  }
  if (v.reminder2_hours_before >= v.reminder1_hours_before) {
    ctx.addIssue({ code: "custom", path: ["reminder2_hours_before"], message: t("form.beforeFirst") });
  }
  if (v.final_warning_hours_before >= v.reminder2_hours_before) {
    ctx.addIssue({ code: "custom", path: ["final_warning_hours_before"], message: t("form.beforeSecond") });
  }
});

function SwitchUpdateForm({ sw, onDone }: { sw: SwitchSettings; onDone: () => void }) {
  const t = useTranslations("settings");
  const { formatHour, formatHours, formatHoursAsDays } = useFormat();
  const switchUpdateSchema = makeSwitchUpdateSchema(t);
  const [preferredHour, setPreferredHour] = useState<string>(
    sw.preferred_checkin_hour !== null && sw.preferred_checkin_hour !== undefined
      ? String(sw.preferred_checkin_hour)
      : ""
  );

  const { register, handleSubmit, watch, formState: { errors } } = useForm({
    resolver: zodResolver(switchUpdateSchema),
    defaultValues: {
      check_in_interval_days: sw.check_in_interval_days,
      reminder1_hours_before: sw.reminder1_hours_before,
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

  const hoursHint = (range: string, field: Parameters<typeof register>[0]) => {
    const time = formatHoursAsDays(Number(watch(field)));
    return time ? t("form.rangeInDays", { range, time }) : range;
  };

  const hourOptions = Array.from({ length: 24 }, (_, i) => ({ value: String(i), label: formatHour(i) }));

  return (
    <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <NumberInput
          label={t("form.interval")}
          info={t("timing.help.interval")}
          hint="1–365"
          suggestions={[1, 2, 3, 5, 7, 10, 14, 21, 30, 60, 90, 180, 365]}
          error={errors.check_in_interval_days?.message}
          {...register("check_in_interval_days")}
        />
        <Select
          label={t("timing.preferredTime")}
          info={t("timing.help.preferredTime")}
          hint={t("form.hourHelp")}
          value={preferredHour}
          onChange={(e) => setPreferredHour(e.target.value)}
        >
          <option value="">{t("form.anyTime")}</option>
          {hourOptions.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </Select>
        <NumberInput
          label={t("form.firstReminder")}
          info={t("timing.help.firstReminder")}
          hint={hoursHint("1–720", "reminder1_hours_before")}
          suggestions={[6, 12, 18, 24, 36, 48, 72, 120, 168, 336, 720]}
          formatSuggestion={formatHours}
          error={errors.reminder1_hours_before?.message}
          {...register("reminder1_hours_before")}
        />
        <NumberInput
          label={t("form.secondReminder")}
          info={t("timing.help.secondReminder")}
          hint={hoursHint("1–72", "reminder2_hours_before")}
          suggestions={[1, 2, 4, 6, 12, 24, 48, 72]}
          formatSuggestion={formatHours}
          error={errors.reminder2_hours_before?.message}
          {...register("reminder2_hours_before")}
        />
        <NumberInput
          label={t("form.finalWarning")}
          info={t("timing.help.finalWarning")}
          hint={hoursHint("1–24", "final_warning_hours_before")}
          suggestions={[1, 2, 4, 6, 12, 24]}
          formatSuggestion={formatHours}
          error={errors.final_warning_hours_before?.message}
          {...register("final_warning_hours_before")}
        />
        <NumberInput
          label={t("form.abortWindow")}
          info={t("timing.help.abortWindow")}
          hint={hoursHint("1–72", "abort_window_hours")}
          suggestions={[1, 2, 4, 6, 12, 24, 48, 72]}
          formatSuggestion={formatHours}
          error={errors.abort_window_hours?.message}
          {...register("abort_window_hours")}
        />
      </div>
      <Button type="submit" loading={mutation.isPending}>{t("form.save")}</Button>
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
    <form
      onSubmit={handleSubmit((d) => mutation.mutate(d))}
      className="max-w-xl space-y-5 border-t border-border pt-5"
    >
      <div>
        <h3 className="text-base font-semibold text-text-primary">{t("pause.title")}</h3>
        <p className="mt-0.5 text-sm text-text-secondary">{t("pause.help")}</p>
      </div>
      <Input
        label={t("pause.resumeDate")}
        type="datetime-local"
        hint={t("pause.resumeHint")}
        {...register("resume_at")}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="warning" loading={mutation.isPending}>{t("pause.title")}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>{tc("cancel")}</Button>
      </div>
    </form>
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
    onSuccess: (updated) => {
      useAuthStore.setState({ user: updated });
      toast({ title: t("account.nameUpdated"), variant: "success" });
      setEditingName(false);
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("account.updateFailed"), variant: "destructive" });
    },
  });

  return (
    <SettingsGroup title={t("account.title")}>
      {editingName ? (
        <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="space-y-5">
          <div className="max-w-xl">
            <Input label={t("account.yourName")} error={errors.display_name?.message} {...register("display_name")} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={mutation.isPending}>{tc("save")}</Button>
            <Button type="button" variant="ghost" onClick={() => setEditingName(false)}>{tc("cancel")}</Button>
          </div>
        </form>
      ) : (
        <SettingRow title={tc("name")} help={user?.display_name ?? "—"}>
          <Button variant="outline" onClick={() => { setEditingEmail(false); setEditingName(true); }}>{tc("edit")}</Button>
        </SettingRow>
      )}

      <ChangeEmailForm
        expanded={editingEmail}
        onExpand={() => { setEditingName(false); setEditingEmail(true); }}
        onCollapse={() => setEditingEmail(false)}
      />

      <SettingRow title={tc("language")} help={t("account.languageHelp")}>
        <LanguageSwitcher className="text-sm" />
      </SettingRow>

      <PlanRow />
      <ExportAccountRow />
      <DeleteAccountRow />
    </SettingsGroup>
  );
}

function PlanRow() {
  const t = useTranslations("common.plan");
  const plan = usePlan();
  if (!plan?.limited) return null;
  const { max_vaults, max_beneficiaries, max_file_size_mb, max_storage_mb } = plan.limits;
  const toSize = (mb: number) => formatBytes(mb * 1024 * 1024);
  return (
    <SettingRow
      title={t("title", { name: t(`names.${plan.plan}`) })}
      help={
        <ul>
          <li>{max_vaults < 0 ? t("vaultsUnlimited") : t("vaults", { count: max_vaults })}</li>
          <li>{max_beneficiaries < 0 ? t("beneficiariesUnlimited") : t("beneficiaries", { count: max_beneficiaries })}</li>
          <li>
            {max_file_size_mb === 0
              ? t("noFiles")
              : max_storage_mb < 0
                ? t("filesOnlySize", { size: toSize(max_file_size_mb), used: formatBytes(plan.storage_used_bytes) })
                : t("files", { size: toSize(max_file_size_mb), total: toSize(max_storage_mb), used: formatBytes(plan.storage_used_bytes) })}
          </li>
        </ul>
      }
    >
      <UpgradeRequest />
    </SettingRow>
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
    <SettingRow title={t("account.exportTitle")} help={t("account.exportHelp")}>
      <Button variant="outline" loading={loading} onClick={handleExport}>{tc("files.download")}</Button>
    </SettingRow>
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
      <SettingRow title={t("account.deleteTitle")} help={t("account.deleteHelp")}>
        <Button
          variant={open ? "ghost" : "destructive"}
          onClick={() => { setOpen((v) => !v); setPassword(""); setCode(""); }}
        >
          {open ? tc("cancel") : tc("delete")}
        </Button>
      </SettingRow>
      {open && (
        <form
          className="mt-5 max-w-xl space-y-5"
          onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}
        >
          <Notice tone="danger">{t("account.deleteWarning")}</Notice>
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
          <Button
            type="submit"
            variant="destructive"
            loading={mutation.isPending}
            disabled={!password || (user?.mfa_enabled && !code.trim())}
          >
            {t("account.deleteButton")}
          </Button>
        </form>
      )}
    </div>
  );
}

// ---- Security section ----
function SecuritySection() {
  const t = useTranslations("settings");

  return (
    <SettingsGroup title={t("security")}>
      <InactivityTimeoutSetting />
      <ChangePasswordForm />
      <MFASection />
      <PasskeysSection />
      <RecoveryKeySection />
    </SettingsGroup>
  );
}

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
    <SettingRow title={t("mfa.title")} help={isMFAEnabled ? t("mfa.enabledHelp") : t("mfa.disabledHelp")}>
      {isMFAEnabled ? (
        <Button variant="outline" onClick={() => setStep("verify")}>{t("mfa.disable")}</Button>
      ) : (
        <Button variant="outline" loading={setupMutation.isPending} onClick={() => setupMutation.mutate()}>{t("setUp")}</Button>
      )}
    </SettingRow>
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
    <div className="space-y-5">
      <SettingRow title={t("mfa.setupTitle")} help={t("mfa.scan")} />
      {qrDataUrl && <img src={qrDataUrl} alt={t("mfa.qrAlt")} className="h-48 w-48 rounded-lg border border-border" />}
      <div className="text-sm">
        <p className="text-text-secondary">{t("mfa.manual")}</p>
        <code className="mt-1 block break-all font-mono text-base tracking-wider text-text-primary">{secret}</code>
      </div>
      <div className="max-w-xs">
        <Input
          label={t("mfa.enterCode")}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          className="font-mono tracking-widest"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => onVerify(code)} loading={isLoading} disabled={code.length !== 6}>{t("mfa.verify")}</Button>
        <Button variant="ghost" onClick={onCancel}>{tc("cancel")}</Button>
      </div>
    </div>
  );
}

function MFABackupCodesStep({ backupCodes, onDone }: { backupCodes: string[]; onDone: () => void }) {
  const t = useTranslations("settings");

  return (
    <div className="space-y-5">
      <SettingRow title={t("mfa.saveCodes")} help={t("mfa.saveCodesHelp")} />
      <div className="grid max-w-md grid-cols-2 gap-x-6 gap-y-2 rounded-lg bg-surface-muted px-5 py-4">
        {backupCodes.map((code) => (
          <code key={code} className="font-mono text-base text-text-primary">{code}</code>
        ))}
      </div>
      <Button onClick={onDone}>{t("mfa.savedCodes")}</Button>
    </div>
  );
}

function MFADisableStep({ onDisable, isLoading, onCancel }: { onDisable: (code: string) => void; isLoading: boolean; onCancel: () => void }) {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const [code, setCode] = useState("");

  return (
    <div className="space-y-5">
      <SettingRow title={t("mfa.disableTitle")} help={t("mfa.disableHelp")} />
      <div className="max-w-xs">
        <Input
          label={t("account.codeLabel")}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={10}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="font-mono tracking-widest"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="destructive" onClick={() => onDisable(code)} loading={isLoading} disabled={code.length < 6}>
          {t("mfa.disable")}
        </Button>
        <Button variant="ghost" onClick={onCancel}>{tc("cancel")}</Button>
      </div>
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
    <SettingRow title={t("timeout.title")} help={t("timeout.help")}>
      <Select aria-label={t("timeout.title")} value={value} onChange={(e) => handleChange(e.target.value)}>
        {INACTIVITY_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{t(o.label)}</option>
        ))}
      </Select>
    </SettingRow>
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
      <SettingRow title={tc("email")} help={<span role="status" className="text-success-700">{t("email.sent")}</span>}>
        <Button variant="ghost" onClick={() => { setSent(false); onCollapse(); }}>{t("email.dismiss")}</Button>
      </SettingRow>
    );
  }

  return (
    <div>
      <SettingRow title={tc("email")} help={user?.email ?? "—"}>
        <Button variant={expanded ? "ghost" : "outline"} onClick={() => { reset(); expanded ? onCollapse() : onExpand(); }}>
          {expanded ? tc("cancel") : t("change")}
        </Button>
      </SettingRow>
      {expanded && (
        <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="mt-5 max-w-xl space-y-5">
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
          <p className="text-sm text-text-muted">{t("email.help")}</p>
          <Button type="submit" loading={mutation.isPending}>{t("email.send")}</Button>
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
      <SettingRow title={tc("password")} help={t("password.help")}>
        <Button variant={showForm ? "ghost" : "outline"} onClick={() => { setShowForm((v) => !v); reset(); }}>
          {showForm ? tc("cancel") : t("change")}
        </Button>
      </SettingRow>
      {showForm && (
        <form onSubmit={handleSubmit((d) => mutation.mutate(d))} className="mt-5 max-w-xl space-y-5">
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
          <Button type="submit" loading={mutation.isPending}>{t("password.update")}</Button>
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
    return <SettingRow title={t("passkeys.title")} help={t("passkeys.mfaFirst")} />;
  }

  return (
    <div className="space-y-5">
      <SettingRow title={t("passkeys.title")} help={t("passkeys.help")} />

      {isLoading ? (
        <p className="text-sm text-text-muted">{tc("loading")}</p>
      ) : passkeys.length > 0 ? (
        <ul className="divide-y divide-border border-y border-border">
          {passkeys.map((pk) => (
            <li key={pk.id} className="flex flex-wrap items-center gap-2 py-3">
              {renamingId === pk.id ? (
                <>
                  <div className="min-w-0 flex-1 basis-48">
                    <Input
                      aria-label={t("passkeys.rename")}
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") renamePasskey(pk.id); if (e.key === "Escape") setRenamingId(null); }}
                      autoFocus
                    />
                  </div>
                  <Button className="h-11" onClick={() => renamePasskey(pk.id)}>{tc("save")}</Button>
                  <Button variant="ghost" className="h-11" onClick={() => setRenamingId(null)}>{tc("cancel")}</Button>
                </>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-text-primary [overflow-wrap:anywhere]">{pk.name}</p>
                    <p className="text-sm text-text-muted">
                      {pk.last_used_at
                        ? t("passkeys.addedAndUsed", { date: formatDate(pk.created_at), time: formatRelative(pk.last_used_at) })
                        : t("passkeys.addedOn", { date: formatDate(pk.created_at) })}
                    </p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => { setRenamingId(pk.id); setRenameValue(pk.name); }}
                    title={t("passkeys.rename")}
                    aria-label={`${t("passkeys.rename")}: ${pk.name}`}
                  >
                    <Pencil className="h-4 w-4" aria-hidden />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="hover:bg-destructive-50 hover:text-destructive"
                    onClick={() => deletePasskey(pk.id, passkeys.length === 1)}
                    title={tc("delete")}
                    aria-label={`${tc("delete")}: ${pk.name}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-secondary">{t("passkeys.empty")}</p>
      )}

      <form className="max-w-xl space-y-5" onSubmit={(e) => { e.preventDefault(); void addPasskey(); }}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label={t("passkeys.nameLabel")}
            placeholder={t("passkeys.namePlaceholder")}
            value={addingName}
            onChange={(e) => setAddingName(e.target.value)}
          />
          <PasswordInput
            id="passkey-current-password"
            label={t("currentPassword")}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <Button type="submit" variant="outline" loading={adding}>{t("passkeys.add")}</Button>
      </form>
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
      <SettingRow title={t("recovery.saved")} help={t("recovery.savedHelp")}>
        <Button variant="outline" onClick={() => setStep("idle")}>{t("recovery.rotate")}</Button>
      </SettingRow>
    );
  }

  return (
    <div className="space-y-5">
      <SettingRow title={t("recovery.title")} help={t("recovery.help")}>
        {step === "idle" && <Button variant="outline" onClick={handleGenerate}>{t("setUp")}</Button>}
      </SettingRow>

      {step === "show" && mnemonic && (
        <>
          <Notice tone="warning">{t("recovery.writeDown")}</Notice>
          <div className="relative">
            <div className={cn(
              "grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg bg-surface-muted px-4 py-4 font-mono text-base text-text-primary sm:grid-cols-4",
              !showMnemonic && "select-none blur-sm"
            )}>
              {words.map((word, i) => (
                <span key={i} className="flex gap-2">
                  <span className="w-6 text-right tabular-nums text-text-muted">{i + 1}.</span> {word}
                </span>
              ))}
            </div>
            {!showMnemonic && (
              <div className="absolute inset-0 flex items-center justify-center">
                <Button variant="outline" onClick={() => setShowMnemonic(true)}>
                  <Eye className="h-4 w-4" aria-hidden /> {t("recovery.reveal")}
                </Button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button disabled={!showMnemonic} onClick={() => setStep("confirm")}>{t("recovery.savedWords")}</Button>
            {showMnemonic && (
              <Button
                variant="outline"
                onClick={() => {
                  const formatted = words
                    .map((w, i) => `${String(i + 1).padStart(2, " ")}. ${w}`)
                    .join("\n");
                  navigator.clipboard.writeText(`${t("recovery.copyTitle", { appName })}\n\n${formatted}`);
                  toast({ title: t("recovery.copied"), variant: "success" });
                }}
              >
                <Copy className="h-4 w-4" aria-hidden /> {t("recovery.copyAll")}
              </Button>
            )}
            <Button variant="ghost" onClick={() => { setStep("idle"); setMnemonic(""); }}>{tc("cancel")}</Button>
          </div>
        </>
      )}

      {step === "confirm" && (
        <div className="max-w-xl space-y-5">
          <Input
            label={t("recovery.confirmWord", { number: confirmIndex + 1 })}
            type="text"
            className="font-mono"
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
          <div className="flex flex-wrap gap-2">
            <Button loading={isLoading} onClick={handleSave}>{t("recovery.save")}</Button>
            <Button variant="ghost" onClick={() => setStep("show")}>{tc("back")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Sessions section ----
const BROWSERS = [["Edg", "Edge"], ["OPR", "Opera"], ["Firefox", "Firefox"], ["FxiOS", "Firefox"], ["Chrome", "Chrome"], ["CriOS", "Chrome"], ["Safari", "Safari"]];
const SYSTEMS = [["iPhone", "iPhone"], ["iPad", "iPad"], ["Android", "Android"], ["Windows", "Windows"], ["Mac OS", "Mac"], ["Linux", "Linux"]];

/** Many browsers also name Chrome, Safari and Linux, so the order of the lists is important. */
function deviceName(info: string) {
  const find = (names: string[][]) => names.find(([key]) => info.includes(key))?.[1];
  return [find(BROWSERS), find(SYSTEMS)].filter(Boolean).join(" · ") || info;
}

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
    <SettingsGroup title={t("sessions.title")}>
      {isLoading && <div><div className="skeleton h-20 rounded-lg" /></div>}
      {!isLoading && (!sessions || sessions.length === 0) && (
        <p className="text-sm text-text-secondary">{t("sessions.empty")}</p>
      )}
      {sessions?.map((session) => (
        <SettingRow
          key={session.id}
          title={<span title={session.device_info}>{session.device_info ? deviceName(session.device_info) : t("sessions.unknownDevice")}</span>}
          help={t("sessions.lastActive", { ip: session.ip_address, time: formatRelative(session.last_used_at) })}
        >
          <Button
            size="icon"
            variant="ghost"
            className="hover:bg-destructive-50 hover:text-destructive"
            title={t("sessions.revoke")}
            aria-label={`${t("sessions.revoke")}: ${session.device_info || t("sessions.unknownDevice")}`}
            disabled={revokeMutation.isPending}
            onClick={() => revokeMutation.mutate(session.id)}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </SettingRow>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-sm text-text-muted">{t("sessions.expiry")}</p>
        {otherSessionCount > 0 && (
          <Button variant="destructive" loading={revokeAllMutation.isPending} onClick={() => revokeAllMutation.mutate()}>
            {t("sessions.revokeAll")}
          </Button>
        )}
      </div>
    </SettingsGroup>
  );
}
