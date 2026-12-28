"use client";

import { DEFAULT_ACCENT_COLOR, DEFAULT_APP_NAME } from "@/lib/brand";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Users,
  ShieldAlert,
  HardDrive,
  Mail,
  Settings2,
  Palette,
  TicketCheck,
  ScrollText,
  LayoutDashboard,
  Database,
  FileStack,
  Loader2,
  LogOut,
  Ban,
  CheckCircle2,
  Trash2,
  RefreshCw,
  Copy,
  Check,
  Download,
  ShieldPlus,
  ShieldMinus,
} from "lucide-react";
import { api, APIError } from "@/lib/api";
import { applyAccentColor } from "@/lib/branding";
import { Button } from "@/components/ui/button";
import { Input, NumberInput } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toaster";
import { LanguageSelect } from "@/components/language-switcher";
import type { Language } from "@/i18n/config";
import { useFormat } from "@/i18n/use-format";
import { useAuthStore } from "@/store/auth";
import { formatBytes } from "@/lib/utils";

export default function AdminPage() {
  const t = useTranslations("admin");
  const { user } = useAuthStore();
  const router = useRouter();

  useEffect(() => {
    if (user && user.role !== "admin") {
      router.replace("/dashboard");
    }
  }, [user, router]);

  if (!user || user.role !== "admin") return null;

  return (
    <div className="space-y-10">
      <div>
        <h1 className="text-2xl font-semibold text-text-primary">{t("title")}</h1>
        <p className="text-sm text-text-secondary mt-1">
          {t("subtitle")}
        </p>
      </div>

      <DashboardSection />
      <UsersSection />
      <ConfigSection />
      <InvitesSection />
      <BrandingSection />
      <EmailQueueSection />
      <AuditLogSection />
    </div>
  );
}

// ── Dashboard ──────────────────────────────────────────────────────────────

function DashboardSection() {
  const t = useTranslations("admin");
  const { data, isLoading } = useQuery({
    queryKey: ["admin-dashboard"],
    queryFn: () => api.getAdminDashboard() as Promise<{
      total_users: number;
      total_vaults: number;
      total_entries: number;
      storage_used_bytes: number;
      switch_status: Record<string, number>;
    }>,
  });

  return (
    <section>
      <SectionHeader icon={<LayoutDashboard className="h-4 w-4" />} title={t("dashboard.title")} />
      {isLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => <div key={i} className="h-20 rounded-xl skeleton" />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label={t("users.title")} value={data?.total_users ?? 0} icon={<Users className="h-4 w-4" />} />
          <StatCard label={t("dashboard.vaults")} value={data?.total_vaults ?? 0} icon={<Database className="h-4 w-4" />} />
          <StatCard label={t("dashboard.entries")} value={data?.total_entries ?? 0} icon={<FileStack className="h-4 w-4" />} />
          <StatCard
            label={t("dashboard.storageUsed")}
            value={formatBytes(data?.storage_used_bytes ?? 0)}
            icon={<HardDrive className="h-4 w-4" />}
          />
        </div>
      )}
      {data?.switch_status && (
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(data.switch_status).map(([status, count]) => (
            <span key={status} className="text-xs px-2 py-1 rounded-full bg-surface border border-border text-text-secondary">
              {status}: <strong>{count}</strong>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function StatCard({ label, value, icon }: { label: string; value: number | string; icon: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-center gap-2 mb-1 text-text-muted">{icon}<span className="text-xs">{label}</span></div>
        <p className="text-2xl font-semibold text-text-primary">{value}</p>
      </CardContent>
    </Card>
  );
}

// ── Users ─────────────────────────────────────────────────────────────────

type AdminUser = {
  id: string;
  email: string;
  display_name: string;
  role: string;
  is_active: boolean;
  mfa_enabled: boolean;
  vault_count: number;
  storage_used_bytes: number;
  last_login_at: string | null;
  created_at: string;
};

function UsersSection() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const { formatDate } = useFormat();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const limit = 20;

  const { data, isLoading } = useQuery({
    queryKey: ["admin-users", page],
    queryFn: () => api.listAdminUsers(limit, page * limit) as Promise<{ users: AdminUser[]; total: number }>,
  });

  const users = data?.users ?? [];
  const total = data?.total ?? 0;

  const disableMutation = useMutation({
    mutationFn: (id: string) => api.disableUser(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["admin-users"] }); toast({ title: t("users.disabledToast"), variant: "success" }); },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failed"), variant: "destructive" }),
  });
  const enableMutation = useMutation({
    mutationFn: (id: string) => api.enableUser(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["admin-users"] }); toast({ title: t("users.enabledToast"), variant: "success" }); },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failed"), variant: "destructive" }),
  });
  const logoutMutation = useMutation({
    mutationFn: (id: string) => api.forceLogoutUser(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["admin-users"] }); toast({ title: t("users.sessionsRevoked"), variant: "success" }); },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failed"), variant: "destructive" }),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteAdminUser(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["admin-users"] }); toast({ title: t("users.deletedToast"), variant: "success" }); },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failed"), variant: "destructive" }),
  });

  const { user: currentUser } = useAuthStore();
  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) => api.setUserRole(id, role),
    onSuccess: (_, { role }) => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast({ title: role === "admin" ? t("users.promotedToast") : t("users.demotedToast"), variant: "success" });
    },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failed"), variant: "destructive" }),
  });

  return (
    <section>
      <SectionHeader icon={<Users className="h-4 w-4" />} title={total > 0 ? t("users.titleCount", { total }) : t("users.title")} />
      <Card>
        <CardContent className="pt-0 px-0 overflow-x-auto">
          {isLoading ? (
            <div className="h-40 skeleton m-4 rounded-lg" />
          ) : users.length === 0 ? (
            <p className="text-sm text-text-muted text-center py-8">{t("users.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-text-muted">
                  <th className="px-4 py-3 text-left font-medium">{t("users.columns.user")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("users.columns.role")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("users.columns.vaults")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("users.columns.storage")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("users.columns.lastLogin")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("columns.status")}</th>
                  <th className="px-4 py-3 text-right font-medium">{t("columns.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-border last:border-0 hover:bg-surface-muted/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-text-primary">{u.display_name}</p>
                      <p className="text-xs text-text-muted">{u.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${u.role === "admin" ? "bg-primary-50 text-primary-700" : "bg-surface border border-border text-text-secondary"}`}>
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-text-secondary">{u.vault_count}</td>
                    <td className="px-4 py-3 text-text-secondary text-xs">{formatBytes(u.storage_used_bytes ?? 0)}</td>
                    <td className="px-4 py-3 text-text-secondary text-xs">
                      {u.last_login_at ? formatDate(u.last_login_at) : tc("time.never")}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${u.is_active ? "bg-success-50 text-success-700" : "bg-rose-50 text-rose-700"}`}>
                        {u.is_active ? t("users.active") : t("users.disabled")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {u.is_active ? (
                          <ActionButton
                            icon={<Ban className="h-3.5 w-3.5" />}
                            label={t("users.disable")}
                            onClick={() => disableMutation.mutate(u.id)}
                            loading={disableMutation.isPending}
                          />
                        ) : (
                          <ActionButton
                            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                            label={t("users.enable")}
                            onClick={() => enableMutation.mutate(u.id)}
                            loading={enableMutation.isPending}
                          />
                        )}
                        <ActionButton
                          icon={<LogOut className="h-3.5 w-3.5" />}
                          label={t("users.forceLogout")}
                          onClick={() => logoutMutation.mutate(u.id)}
                          loading={logoutMutation.isPending}
                        />
                        {u.id !== currentUser?.id && (
                          u.role === "admin" ? (
                            <ActionButton
                              icon={<ShieldMinus className="h-3.5 w-3.5" />}
                              label={t("users.removeAdmin")}
                              onClick={() => {
                                if (confirm(t("users.confirmRemoveAdmin", { email: u.email }))) {
                                  roleMutation.mutate({ id: u.id, role: "user" });
                                }
                              }}
                              loading={roleMutation.isPending}
                            />
                          ) : (
                            <ActionButton
                              icon={<ShieldPlus className="h-3.5 w-3.5" />}
                              label={t("users.makeAdmin")}
                              onClick={() => {
                                if (confirm(t("users.confirmMakeAdmin", { email: u.email }))) {
                                  roleMutation.mutate({ id: u.id, role: "admin" });
                                }
                              }}
                              loading={roleMutation.isPending}
                            />
                          )
                        )}
                        {u.role !== "admin" && (
                          <ActionButton
                            icon={<Trash2 className="h-3.5 w-3.5" />}
                            label={tc("delete")}
                            onClick={() => {
                              if (confirm(t("users.confirmDelete", { email: u.email }))) {
                                deleteMutation.mutate(u.id);
                              }
                            }}
                            loading={deleteMutation.isPending}
                            destructive
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
      {total > limit && (
        <div className="flex items-center justify-between mt-2 text-sm text-text-secondary">
          <span>{t("showing", { from: page * limit + 1, to: Math.min((page + 1) * limit, total), total })}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>{t("previous")}</Button>
            <Button size="sm" variant="outline" disabled={(page + 1) * limit >= total} onClick={() => setPage(p => p + 1)}>{t("next")}</Button>
          </div>
        </div>
      )}
    </section>
  );
}

// ── Invites ───────────────────────────────────────────────────────────────

type InviteCode = {
  id: string;
  code: string;
  expires_at: string;
  used_at: string | null;
  used_by: string | null;
  created_at: string;
};

function InvitesSection() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const { formatDate } = useFormat();
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [sendEmail, setSendEmail] = useState("");
  const [sendLanguage, setSendLanguage] = useState<Language>(locale);

  const { data: rawInvites, isLoading } = useQuery({
    queryKey: ["admin-invites"],
    queryFn: () => api.listInvites() as Promise<InviteCode[]>,
  });
  const invites = rawInvites ?? [];

  const createMutation = useMutation({
    mutationFn: () => api.createInvite(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-invites"] }),
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failed"), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteInvite(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["admin-invites"] }); toast({ title: t("invites.revokedToast"), variant: "success" }); },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failed"), variant: "destructive" }),
  });

  const sendMutation = useMutation({
    mutationFn: ({ id, email, language }: { id: string; email: string; language: Language }) =>
      api.sendInviteEmail(id, email, language),
    onSuccess: () => {
      toast({ title: t("invites.sentToast"), variant: "success" });
      setSendingId(null);
      setSendEmail("");
    },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("invites.sendFailed"), variant: "destructive" }),
  });

  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(code);
      setTimeout(() => setCopied(null), 2000);
    });
  };

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <SectionHeader icon={<TicketCheck className="h-4 w-4" />} title={t("invites.title")} noMargin />
        <Button size="sm" loading={createMutation.isPending} onClick={() => createMutation.mutate()}>
          {t("invites.generate")}
        </Button>
      </div>
      <Card>
        <CardContent className="pt-4">
          {isLoading ? (
            <div className="h-20 skeleton rounded-lg" />
          ) : invites.length === 0 ? (
            <p className="text-sm text-text-muted text-center py-4">{t("invites.empty")}</p>
          ) : (
            <div className="space-y-1">
              {invites.map((ic) => (
                <div key={ic.id} className="border-b border-border last:border-0 py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 overflow-hidden">
                      <code className="text-sm font-mono text-text-primary block truncate">{ic.code}</code>
                      <p className="text-xs text-text-muted mt-0.5">
                        {ic.used_at
                          ? t("invites.used", { date: formatDate(ic.used_at) })
                          : t("invites.expires", { date: formatDate(ic.expires_at) })}
                      </p>
                    </div>
                    {!ic.used_at && (
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <Button size="sm" variant="ghost" onClick={() => copyCode(ic.code)}>
                          {copied === ic.code ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => { setSendingId(sendingId === ic.id ? null : ic.id); setSendEmail(""); setSendLanguage(locale); }}
                        >
                          <Mail className="h-3.5 w-3.5" />
                        </Button>
                        <ActionButton
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                          label={t("invites.revoke")}
                          onClick={() => {
                            if (confirm(t("invites.confirmRevoke"))) {
                              deleteMutation.mutate(ic.id);
                            }
                          }}
                          loading={deleteMutation.isPending}
                          destructive
                        />
                      </div>
                    )}
                  </div>
                  {sendingId === ic.id && (
                    <div className="flex flex-wrap items-end gap-2 mt-2">
                      <Input
                        type="email"
                        placeholder="recipient@example.com"
                        value={sendEmail}
                        onChange={(e) => setSendEmail(e.target.value)}
                        className="flex-1 text-sm"
                      />
                      <LanguageSelect label={tc("emailLanguage")} value={sendLanguage} onChange={setSendLanguage} />
                      <Button
                        size="sm"
                        loading={sendMutation.isPending}
                        onClick={() => sendMutation.mutate({ id: ic.id, email: sendEmail, language: sendLanguage })}
                      >
                        {t("invites.send")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setSendingId(null)}>{tc("cancel")}</Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

// ── Config ────────────────────────────────────────────────────────────────

function SecretInput({ label, saved, value, onChange, onRemove }: {
  label: string;
  saved: boolean;
  value: string;
  onChange: (value: string) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("admin");
  return (
    <div>
      <Input
        label={label}
        type="password"
        autoComplete="new-password"
        placeholder={saved ? t("config.secretSaved") : ""}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {saved && (
        <button type="button" onClick={onRemove} className="mt-1 text-xs text-text-muted underline hover:text-destructive">
          {t("config.removeSaved")}
        </button>
      )}
    </div>
  );
}

function ConfigSection() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [smtpTestEmail, setSmtpTestEmail] = useState("");
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [testingStorage, setTestingStorage] = useState(false);

  const { data: config = {}, isLoading } = useQuery({
    queryKey: ["admin-config"],
    queryFn: () => api.getAdminConfig() as Promise<Record<string, string>>,
  });

  const mutation = useMutation({
    mutationFn: (data: Record<string, string>) => api.updateAdminConfig(data),
    onSuccess: () => {
      toast({ title: t("config.savedToast"), variant: "success" });
      setEditing(false);
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failedToSave"), variant: "destructive" }),
  });

  const handleSave = () => {
    const data = { ...form };
    // The server never sends the saved secrets. An empty field means: keep the saved value.
    if (!data.s3_secret_key) delete data.s3_secret_key;
    if (!data.smtp_pass_override) delete data.smtp_pass_override;
    mutation.mutate(data);
  };

  const handleEdit = () => {
    setForm({
      max_file_size_mb: config.max_file_size_mb ?? "100",
      registration_mode: config.registration_mode ?? "invite",
      login_counts_as_checkin: config.login_counts_as_checkin ?? "true",
      downtime_grace_threshold_hours: config.downtime_grace_threshold_hours ?? "1",
      cascade_window_default: config.cascade_window_default ?? "14",
      storage_backend: config.storage_backend ?? "local",
      s3_endpoint: config.s3_endpoint ?? "",
      s3_bucket: config.s3_bucket ?? "",
      s3_region: config.s3_region ?? "",
      s3_access_key: config.s3_access_key ?? "",
      s3_secret_key: "",
      smtp_host_override: config.smtp_host_override ?? "",
      smtp_port_override: config.smtp_port_override ?? "",
      smtp_user_override: config.smtp_user_override ?? "",
      smtp_pass_override: "",
      smtp_from_override: config.smtp_from_override ?? "",
      smtp_tls_override: config.smtp_tls_override ?? "starttls",
    });
    setEditing(true);
  };

  const handleTestSMTP = async () => {
    if (!smtpTestEmail) { toast({ title: t("config.testEmailRequired"), variant: "destructive" }); return; }
    setTestingSmtp(true);
    try {
      await api.testSMTP(smtpTestEmail, locale);
      toast({ title: t("config.testEmailSent"), variant: "success" });
    } catch (e) {
      toast({ title: e instanceof APIError ? e.message : t("config.smtpTestFailed"), variant: "destructive" });
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleTestStorage = async () => {
    setTestingStorage(true);
    try {
      await api.testStorage();
      toast({ title: t("config.storageOk"), variant: "success" });
    } catch (e) {
      toast({ title: e instanceof APIError ? e.message : t("config.storageTestFailed"), variant: "destructive" });
    } finally {
      setTestingStorage(false);
    }
  };

  const isS3 = (editing ? form.storage_backend : (config.storage_backend ?? "local")) === "s3";

  return (
    <section>
      <SectionHeader icon={<Settings2 className="h-4 w-4" />} title={t("config.title")} />
      <Card>
        <CardContent className="pt-5">
          {isLoading ? (
            <div className="h-24 skeleton rounded-lg" />
          ) : editing ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <NumberInput
                  label={t("config.maxFileSize")}
                  value={form.max_file_size_mb}
                  onChange={(e) => setForm(f => ({ ...f, max_file_size_mb: e.target.value }))}
                  suggestions={[50, 100, 200, 500, 1000]}
                />
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-secondary">{t("config.registrationMode")}</label>
                  <select
                    value={form.registration_mode}
                    onChange={(e) => setForm(f => ({ ...f, registration_mode: e.target.value }))}
                    className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <option value="open">{t("config.registrationOpenOption")}</option>
                    <option value="invite">{t("config.inviteOnly")}</option>
                    <option value="closed">{t("config.registrationClosedOption")}</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-secondary">{t("config.loginCheckin")}</label>
                  <select
                    value={form.login_counts_as_checkin}
                    onChange={(e) => setForm(f => ({ ...f, login_counts_as_checkin: e.target.value }))}
                    className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <option value="true">{t("config.loginYesOption")}</option>
                    <option value="false">{t("config.loginNoOption")}</option>
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <NumberInput
                    label={t("config.graceHours")}
                    hint={t("config.graceHint")}
                    value={form.downtime_grace_threshold_hours}
                    onChange={(e) => setForm(f => ({ ...f, downtime_grace_threshold_hours: e.target.value }))}
                    suggestions={[1, 2, 4, 6, 12, 24]}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <NumberInput
                    label={t("config.cascadeDays")}
                    hint={t("config.cascadeHint")}
                    value={form.cascade_window_default}
                    onChange={(e) => setForm(f => ({ ...f, cascade_window_default: e.target.value }))}
                    suggestions={[7, 14, 21, 30]}
                  />
                </div>
              </div>

              <hr className="border-border" />
              <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">{t("config.storageHeading")}</p>
              <div className="space-y-1">
                <label className="text-xs font-medium text-text-secondary">{t("config.backend")}</label>
                <select
                  value={form.storage_backend}
                  onChange={(e) => setForm(f => ({ ...f, storage_backend: e.target.value }))}
                  className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/50"
                >
                  <option value="local">{t("config.localDisk")}</option>
                  <option value="s3">{t("config.s3Option")}</option>
                </select>
              </div>
              {isS3 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input label={t("config.s3Endpoint")} placeholder="s3.amazonaws.com" value={form.s3_endpoint} onChange={(e) => setForm(f => ({ ...f, s3_endpoint: e.target.value }))} />
                  <Input label={t("config.bucket")} placeholder="my-vault-files" value={form.s3_bucket} onChange={(e) => setForm(f => ({ ...f, s3_bucket: e.target.value }))} />
                  <Input label={t("config.region")} placeholder="us-east-1" value={form.s3_region} onChange={(e) => setForm(f => ({ ...f, s3_region: e.target.value }))} />
                  <Input label={t("config.accessKey")} value={form.s3_access_key} onChange={(e) => setForm(f => ({ ...f, s3_access_key: e.target.value }))} />
                  <SecretInput label={t("config.secretKey")} saved={config.s3_secret_key_saved === "true"} value={form.s3_secret_key} onChange={(v) => setForm(f => ({ ...f, s3_secret_key: v }))} onRemove={() => mutation.mutate({ s3_secret_key: "" })} />
                </div>
              )}

              <hr className="border-border" />
              <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">{t("config.smtpHeading")}</p>
              <p className="text-xs text-text-muted -mt-3">{t("config.smtpNote")}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input label={t("config.smtpHost")} placeholder="smtp.example.com" value={form.smtp_host_override} onChange={(e) => setForm(f => ({ ...f, smtp_host_override: e.target.value }))} />
                <Input label={t("config.smtpPort")} placeholder="587" value={form.smtp_port_override} onChange={(e) => setForm(f => ({ ...f, smtp_port_override: e.target.value }))} />
                <Input label={t("config.smtpUsername")} placeholder="user@example.com" value={form.smtp_user_override} onChange={(e) => setForm(f => ({ ...f, smtp_user_override: e.target.value }))} />
                <SecretInput label={t("config.smtpPassword")} saved={config.smtp_pass_override_saved === "true"} value={form.smtp_pass_override} onChange={(v) => setForm(f => ({ ...f, smtp_pass_override: v }))} onRemove={() => mutation.mutate({ smtp_pass_override: "" })} />
                <Input label={t("config.fromAddress")} placeholder="noreply@example.com" value={form.smtp_from_override} onChange={(e) => setForm(f => ({ ...f, smtp_from_override: e.target.value }))} />
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-secondary">{t("config.tlsMode")}</label>
                  <select
                    value={form.smtp_tls_override}
                    onChange={(e) => setForm(f => ({ ...f, smtp_tls_override: e.target.value }))}
                    className="w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-primary/50"
                  >
                    <option value="tls">{t("config.tlsImplicit")}</option>
                    <option value="starttls">{t("config.starttls")}</option>
                    <option value="none">{t("config.tlsNone")}</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>{tc("cancel")}</Button>
                <Button size="sm" loading={mutation.isPending} onClick={handleSave}>{tc("save")}</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <InfoRow label={t("config.maxUpload")} value={`${config.max_file_size_mb ?? "—"} MB`} />
                  <InfoRow label={t("config.registration")} value={
                    config.registration_mode === "open" ? t("config.open")
                    : config.registration_mode === "closed" ? t("config.closed")
                    : t("config.inviteOnly")
                  } />
                  <InfoRow
                    label={t("config.loginCheckin")}
                    value={(config.login_counts_as_checkin ?? "true") === "false" ? t("config.loginNo") : t("config.loginYes")}
                  />
                  <InfoRow
                    label={t("config.graceThreshold")}
                    value={t("config.graceValue", { count: Number(config.downtime_grace_threshold_hours ?? "1") })}
                  />
                  <InfoRow
                    label={t("config.cascadeWindow")}
                    value={t("config.cascadeValue", { count: Number(config.cascade_window_default ?? "14") })}
                  />
                  <InfoRow label={t("config.storageBackend")} value={config.storage_backend === "s3" ? t("config.s3Compatible") : t("config.localDisk")} />
                  {config.storage_backend === "s3" && config.s3_bucket && (
                    <InfoRow label={t("config.s3Bucket")} value={config.s3_bucket} />
                  )}
                </div>
                <Button size="sm" variant="outline" onClick={handleEdit} className="self-start">{tc("edit")}</Button>
              </div>
              <hr className="border-border" />
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-text-secondary">{t("config.testConnection")}</p>
                  <p className="text-xs text-text-muted mt-0.5">
                    {config.storage_backend === "s3"
                      ? config.s3_bucket ? t("config.s3WithBucket", { bucket: config.s3_bucket }) : t("config.s3Compatible")
                      : t("config.localDisk")}
                  </p>
                </div>
                <Button size="sm" variant="outline" loading={testingStorage} onClick={handleTestStorage}>
                  {t("config.testStorage")}
                </Button>
              </div>
              <hr className="border-border" />
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">SMTP</p>
                {config.smtp_host_override ? (
                  <>
                    <InfoRow label={t("config.host")} value={`${config.smtp_host_override}${config.smtp_port_override ? `:${config.smtp_port_override}` : ""}`} />
                    <InfoRow label={t("config.from")} value={config.smtp_from_override || "—"} />
                    <InfoRow label={t("config.tlsMode")} value={config.smtp_tls_override || "starttls"} />
                  </>
                ) : (
                  <p className="text-xs text-text-muted">{t("config.noOverrides")}</p>
                )}
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label={t("config.testSmtpLabel")}
                    type="email"
                    placeholder="you@example.com"
                    value={smtpTestEmail}
                    onChange={(e) => setSmtpTestEmail(e.target.value)}
                  />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  loading={testingSmtp}
                  onClick={handleTestSMTP}
                  className="mb-0.5"
                >
                  {t("config.sendTest")}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

// ── Branding ──────────────────────────────────────────────────────────────

function BrandingSection() {
  const t = useTranslations("admin");
  const tc = useTranslations("common");
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [appName, setAppName] = useState("");
  const [accentColor, setAccentColor] = useState("");

  const { data: config = {}, isLoading } = useQuery({
    queryKey: ["admin-config"],
    queryFn: () => api.getAdminConfig() as Promise<Record<string, string>>,
  });

  const mutation = useMutation({
    mutationFn: (data: Record<string, string>) => api.updateAdminConfig(data),
    onSuccess: (_, variables) => {
      toast({ title: t("branding.savedToast"), variant: "success" });
      setEditing(false);
      // Apply color immediately without waiting for a refetch
      if (variables.app_accent_color) applyAccentColor(variables.app_accent_color);
      // Update branding cache directly so sidebar name & BrandingApplier update instantly
      queryClient.setQueryData(["branding"], {
        app_name: variables.app_name_override ?? "",
        accent_color: variables.app_accent_color ?? "",
      });
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failedToSave"), variant: "destructive" }),
  });

  const handleEdit = () => {
    setAppName(config.app_name_override ?? "");
    setAccentColor(config.app_accent_color || DEFAULT_ACCENT_COLOR);
    setEditing(true);
  };

  return (
    <section>
      <SectionHeader icon={<Palette className="h-4 w-4" />} title={t("branding.title")} />
      <Card>
        <CardContent className="pt-5">
          {isLoading ? <div className="h-16 skeleton rounded-lg" /> : editing ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t("branding.appNameOverride")}
                  placeholder={DEFAULT_APP_NAME}
                  hint={t("branding.appNameHint")}
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                />
                <div className="space-y-1">
                  <label className="text-xs font-medium text-text-secondary">{t("branding.accentColor")}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={accentColor || DEFAULT_ACCENT_COLOR}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="h-9 w-12 rounded border border-border cursor-pointer"
                    />
                    <Input
                      placeholder={DEFAULT_ACCENT_COLOR}
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>{tc("cancel")}</Button>
                <Button size="sm" loading={mutation.isPending} onClick={() => mutation.mutate({ app_name_override: appName, app_accent_color: accentColor })}>
                  {tc("save")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <InfoRow label={t("branding.appName")} value={config.app_name_override || t("branding.defaultValue", { value: DEFAULT_APP_NAME })} />
                <div className="flex items-center gap-4 py-0.5">
                  <span className="text-xs text-text-muted whitespace-nowrap w-44 flex-shrink-0">{t("branding.accentColor")}</span>
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-4 h-4 rounded border border-border flex-shrink-0" style={{ background: config.app_accent_color || DEFAULT_ACCENT_COLOR }} />
                    <span className="text-sm text-text-primary font-mono">{config.app_accent_color || t("branding.defaultValue", { value: DEFAULT_ACCENT_COLOR })}</span>
                  </div>
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={handleEdit}>{tc("edit")}</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

// ── Email Queue ───────────────────────────────────────────────────────────

type EmailQueueEntry = {
  id: string;
  to_email: string;
  subject: string;
  template_name: string;
  status: string;
  attempts: number;
  error_message: string | null;
  created_at: string;
};

function EmailQueueSection() {
  const t = useTranslations("admin");
  const { formatDate } = useFormat();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["admin-email-queue", statusFilter],
    queryFn: () => api.getEmailQueue(statusFilter || undefined) as Promise<{ entries: EmailQueueEntry[]; total: number }>,
  });

  const entries = data?.entries ?? [];

  const retryMutation = useMutation({
    mutationFn: (id: string) => api.retryEmail(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["admin-email-queue"] }); toast({ title: t("queue.retryToast"), variant: "success" }); },
    onError: (e) => toast({ title: e instanceof APIError ? e.message : t("failed"), variant: "destructive" }),
  });

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <SectionHeader icon={<Mail className="h-4 w-4" />} title={t("queue.title")} noMargin />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="text-sm rounded-md border border-border bg-surface px-2 py-1 text-text-secondary focus:outline-none focus:ring-1 focus:ring-primary/50"
        >
          <option value="">{t("queue.filter.all")}</option>
          <option value="pending">{t("queue.filter.pending")}</option>
          <option value="sent">{t("queue.filter.sent")}</option>
          <option value="failed">{t("queue.filter.failed")}</option>
        </select>
      </div>
      <Card>
        <CardContent className="pt-0 px-0 overflow-x-auto">
          {isLoading ? <div className="h-32 skeleton m-4 rounded-lg" /> : entries.length === 0 ? (
            <p className="text-sm text-text-muted text-center py-8">{t("queue.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-text-muted">
                  <th className="px-4 py-3 text-left font-medium">{t("queue.columns.to")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("queue.columns.template")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("columns.status")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("queue.columns.attempts")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("queue.columns.sent")}</th>
                  <th className="px-4 py-3 text-right font-medium">{t("columns.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b border-border last:border-0 hover:bg-surface-muted/40">
                    <td className="px-4 py-3 text-text-primary">{e.to_email}</td>
                    <td className="px-4 py-3 text-text-secondary font-mono text-xs">{e.template_name}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={e.status} />
                    </td>
                    <td className="px-4 py-3 text-text-secondary">{e.attempts}</td>
                    <td className="px-4 py-3 text-text-muted text-xs">{formatDate(e.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      {e.status === "failed" && (
                        <ActionButton
                          icon={<RefreshCw className="h-3.5 w-3.5" />}
                          label={t("queue.retry")}
                          onClick={() => retryMutation.mutate(e.id)}
                          loading={retryMutation.isPending}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

// ── Audit Log ─────────────────────────────────────────────────────────────

type AuditEntry = {
  id: string;
  user_id: string;
  event_type: string;
  event_data: string;
  ip_address: string;
  created_at: string;
};

function AuditLogSection() {
  const t = useTranslations("admin");
  const { formatDate } = useFormat();
  const [eventFilter, setEventFilter] = useState("");
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState(false);
  const limit = 30;

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await api.exportAuditLog({ event_type: eventFilter || undefined });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "audit-log.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast({ title: e instanceof APIError ? e.message : t("audit.exportFailed"), variant: "destructive" });
    } finally {
      setExporting(false);
    }
  };

  const { data, isLoading } = useQuery({
    queryKey: ["admin-audit-log", eventFilter, page],
    queryFn: () => api.getAdminAuditLog({ event_type: eventFilter || undefined, limit, offset: page * limit }) as Promise<{ entries: AuditEntry[]; total: number }>,
  });

  const entries = data?.entries ?? [];
  const total = data?.total ?? 0;

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <SectionHeader icon={<ScrollText className="h-4 w-4" />} title={t("audit.title")} noMargin />
        <div className="flex items-center gap-2">
          <Input
            placeholder={t("audit.filterPlaceholder")}
            value={eventFilter}
            onChange={(e) => { setEventFilter(e.target.value); setPage(0); }}
            className="w-48 text-sm"
          />
          <Button size="sm" variant="outline" loading={exporting} onClick={handleExport}>
            <Download className="h-3.5 w-3.5 mr-1" />
            {t("audit.exportCsv")}
          </Button>
        </div>
      </div>
      <Card>
        <CardContent className="pt-0 px-0 overflow-x-auto">
          {isLoading ? <div className="h-32 skeleton m-4 rounded-lg" /> : entries.length === 0 ? (
            <p className="text-sm text-text-muted text-center py-8">{t("audit.empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-text-muted">
                  <th className="px-4 py-3 text-left font-medium">{t("audit.columns.event")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("audit.columns.userId")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("audit.columns.ip")}</th>
                  <th className="px-4 py-3 text-left font-medium">{t("audit.columns.time")}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b border-border last:border-0 hover:bg-surface-muted/40">
                    <td className="px-4 py-3 font-mono text-xs text-text-primary">{e.event_type}</td>
                    <td className="px-4 py-3 text-text-muted font-mono text-xs">{e.user_id?.slice(0, 8)}…</td>
                    <td className="px-4 py-3 text-text-muted text-xs">{e.ip_address}</td>
                    <td className="px-4 py-3 text-text-muted text-xs whitespace-nowrap">{formatDate(e.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
      {total > limit && (
        <div className="flex items-center justify-between mt-2 text-sm text-text-secondary">
          <span>{t("showing", { from: page * limit + 1, to: Math.min((page + 1) * limit, total), total })}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>{t("previous")}</Button>
            <Button size="sm" variant="outline" disabled={(page + 1) * limit >= total} onClick={() => setPage(p => p + 1)}>{t("next")}</Button>
          </div>
        </div>
      )}
    </section>
  );
}

// ── Shared components ─────────────────────────────────────────────────────

function SectionHeader({ icon, title, noMargin }: { icon: React.ReactNode; title: string; noMargin?: boolean }) {
  return (
    <h2 className={`text-base font-semibold text-text-primary flex items-center gap-2 ${noMargin ? "" : "mb-3"}`}>
      {icon}{title}
    </h2>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:gap-4 py-0.5 gap-0.5">
      <span className="text-xs text-text-muted sm:whitespace-nowrap sm:w-44 sm:flex-shrink-0">{label}</span>
      <span className="text-sm text-text-primary">{value}</span>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === "sent" ? "bg-success-50 text-success-700"
    : status === "failed" ? "bg-rose-50 text-rose-700"
    : "bg-amber-50 text-amber-700";
  return <span className={`text-xs px-2 py-0.5 rounded-full ${cls}`}>{status}</span>;
}

function ActionButton({
  icon, label, onClick, loading, destructive,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  loading?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      title={label}
      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors disabled:opacity-50
        ${destructive
          ? "text-rose-600 hover:bg-rose-50"
          : "text-text-secondary hover:bg-surface-muted hover:text-text-primary"
        }`}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
    </button>
  );
}
