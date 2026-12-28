"use client";

import { DEFAULT_ACCENT_COLOR, DEFAULT_APP_NAME } from "@/lib/brand";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDownCircle, ArrowUpCircle, Ban, Check, CheckCircle2, Copy, Download, Loader2, LogOut, Mail, RefreshCw, ShieldMinus, ShieldPlus, Trash2 } from "lucide-react";
import { api, APIError } from "@/lib/api";
import { applyAccentColor } from "@/lib/branding";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, NumberInput, Select } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Detail, DetailList, listClass, PageHeader, SectionHeading } from "@/components/ui/page";
import { toast } from "@/components/ui/toaster";
import { LanguageSelect } from "@/components/language-switcher";
import type { Language } from "@/i18n/config";
import { useFormat } from "@/i18n/use-format";
import { useAuthStore } from "@/store/auth";
import type { Plan } from "@/types";
import { cn, formatBytes } from "@/lib/utils";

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
    <div className="space-y-12">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />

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

const PLANS: Plan[] = ["free", "plus"];
const PLAN_LIMITS = ["max_vaults", "max_beneficiaries", "max_file_size_mb", "max_storage_mb"] as const;

function useAdminConfig() {
  return useQuery({ queryKey: ["admin-config"], queryFn: () => api.getAdminConfig() });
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
      <SectionHeading title={t("dashboard.title")} />
      {isLoading ? (
        <div className="skeleton h-28 rounded-lg" />
      ) : (
        <div className="rounded-lg border border-border bg-surface px-4 py-5 sm:px-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
            <Stat label={t("users.title")} value={data?.total_users ?? 0} />
            <Stat label={t("dashboard.vaults")} value={data?.total_vaults ?? 0} />
            <Stat label={t("dashboard.entries")} value={data?.total_entries ?? 0} />
            <Stat label={t("dashboard.storageUsed")} value={formatBytes(data?.storage_used_bytes ?? 0)} />
          </dl>
          {data?.switch_status && Object.keys(data.switch_status).length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-5">
              {Object.entries(data.switch_status).map(([status, count]) => (
                <Badge key={status} tone={status === "triggered" ? "danger" : status === "active" ? "success" : "neutral"}>
                  {status}: {count}
                </Badge>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div>
      <dt className="text-sm text-text-muted">{label}</dt>
      <dd className="text-xl font-bold tabular-nums text-text-primary">{value}</dd>
    </div>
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
  plan: Plan;
  plan_requested_at: string | null;
  plan_request_note: string;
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

  const planMutation = useMutation({
    mutationFn: ({ user, plan }: { user: AdminUser; plan: Plan }) => api.setUserPlan(user.id, plan),
    onSuccess: (_, { user, plan }) => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      const title = !user.plan_requested_at ? "users.planToast" : plan === "plus" ? "users.approvedToast" : "users.declinedToast";
      toast({ title: t(title), variant: "success" });
    },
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
      <SectionHeading title={total > 0 ? t("users.titleCount", { total }) : t("users.title")} />
      <TableFrame>
          {isLoading ? (
            <div className="skeleton m-4 h-40 rounded-lg" />
          ) : users.length === 0 ? (
            <p className="px-5 py-6 text-sm text-text-secondary">{t("users.empty")}</p>
          ) : (
            <table className="w-full min-w-[56rem] text-sm">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="px-4 py-3.5 text-left font-medium">{t("users.columns.user")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("users.columns.role")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("users.columns.plan")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("users.columns.vaults")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("users.columns.storage")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("users.columns.lastLogin")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("columns.status")}</th>
                  <th className="px-4 py-3.5 text-right font-medium">{t("columns.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-border last:border-0 hover:bg-surface-muted">
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-text-primary">{u.display_name}</p>
                      <p className="text-text-muted">{u.email}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={u.role === "admin" ? "primary" : "neutral"}>{u.role}</Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      {u.role === "admin" ? (
                        <span className="text-text-muted">—</span>
                      ) : u.plan_requested_at ? (
                        <div className="max-w-xs space-y-2">
                          <Badge tone="warning">{t("users.requestedPlus")}</Badge>
                          {u.plan_request_note && (
                            <p className="whitespace-pre-wrap text-text-secondary [overflow-wrap:anywhere]">{u.plan_request_note}</p>
                          )}
                          <div className="flex gap-2">
                            <Button disabled={planMutation.isPending} onClick={() => planMutation.mutate({ user: u, plan: "plus" })}>
                              {t("users.approve")}
                            </Button>
                            <Button variant="outline" disabled={planMutation.isPending} onClick={() => planMutation.mutate({ user: u, plan: "free" })}>
                              {t("users.decline")}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Badge tone={u.plan === "plus" ? "success" : "neutral"}>{tc(`plan.names.${u.plan}`)}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-text-secondary">{u.vault_count}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-text-secondary">{formatBytes(u.storage_used_bytes ?? 0)}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-text-secondary">
                      {u.last_login_at ? formatDate(u.last_login_at) : tc("time.never")}
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={u.is_active ? "success" : "danger"}>
                        {u.is_active ? t("users.active") : t("users.disabled")}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {u.is_active ? (
                          <ActionButton
                            icon={<Ban className="h-4 w-4" />}
                            label={t("users.disable")}
                            onClick={() => disableMutation.mutate(u.id)}
                            loading={disableMutation.isPending}
                          />
                        ) : (
                          <ActionButton
                            icon={<CheckCircle2 className="h-4 w-4" />}
                            label={t("users.enable")}
                            onClick={() => enableMutation.mutate(u.id)}
                            loading={enableMutation.isPending}
                          />
                        )}
                        <ActionButton
                          icon={<LogOut className="h-4 w-4" />}
                          label={t("users.forceLogout")}
                          onClick={() => logoutMutation.mutate(u.id)}
                          loading={logoutMutation.isPending}
                        />
                        {u.role !== "admin" && !u.plan_requested_at && (
                          u.plan === "plus" ? (
                            <ActionButton
                              icon={<ArrowDownCircle className="h-4 w-4" />}
                              label={t("users.setFree")}
                              onClick={() => {
                                if (confirm(t("users.confirmSetFree", { email: u.email }))) {
                                  planMutation.mutate({ user: u, plan: "free" });
                                }
                              }}
                              loading={planMutation.isPending}
                            />
                          ) : (
                            <ActionButton
                              icon={<ArrowUpCircle className="h-4 w-4" />}
                              label={t("users.setPlus")}
                              onClick={() => planMutation.mutate({ user: u, plan: "plus" })}
                              loading={planMutation.isPending}
                            />
                          )
                        )}
                        {u.id !== currentUser?.id && (
                          u.role === "admin" ? (
                            <ActionButton
                              icon={<ShieldMinus className="h-4 w-4" />}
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
                              icon={<ShieldPlus className="h-4 w-4" />}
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
                            icon={<Trash2 className="h-4 w-4" />}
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
      </TableFrame>
      {total > limit && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-text-secondary">
          <span>{t("showing", { from: page * limit + 1, to: Math.min((page + 1) * limit, total), total })}</span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>{t("previous")}</Button>
            <Button variant="outline" disabled={(page + 1) * limit >= total} onClick={() => setPage(p => p + 1)}>{t("next")}</Button>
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
  plan: Plan;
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
  const [plan, setPlan] = useState<Plan>("free");

  const { data: rawInvites, isLoading } = useQuery({
    queryKey: ["admin-invites"],
    queryFn: () => api.listInvites() as Promise<InviteCode[]>,
  });
  const invites = rawInvites ?? [];

  const createMutation = useMutation({
    mutationFn: () => api.createInvite(plan),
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
      <SectionHeading title={t("invites.title")}>
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label={t("invites.plan")} title={t("invites.plan")} value={plan} onChange={(e) => setPlan(e.target.value as Plan)}>
            {PLANS.map((p) => <option key={p} value={p}>{tc(`plan.names.${p}`)}</option>)}
          </Select>
          <Button className="h-11" loading={createMutation.isPending} onClick={() => createMutation.mutate()}>{t("invites.generate")}</Button>
        </div>
      </SectionHeading>
      {isLoading ? (
        <div className="skeleton h-20 rounded-lg" />
      ) : invites.length === 0 ? (
        <p className="text-base text-text-secondary">{t("invites.empty")}</p>
      ) : (
            <ul className={listClass}>
              {invites.map((ic) => (
                <li key={ic.id} className="px-4 py-3 sm:px-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 overflow-hidden">
                      <code className="block truncate font-mono text-base text-text-primary">{ic.code}</code>
                      <p className="text-sm text-text-muted">
                        {ic.used_at
                          ? t("invites.used", { date: formatDate(ic.used_at) })
                          : t("invites.expires", { date: formatDate(ic.expires_at) })}
                        {` · ${tc(`plan.names.${ic.plan}`)}`}
                      </p>
                    </div>
                    {!ic.used_at && (
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <Button size="icon" variant="ghost" title={tc("copy")} aria-label={tc("copy")} onClick={() => copyCode(ic.code)}>
                          {copied === ic.code ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title={t("invites.send")}
                          aria-label={t("invites.send")}
                          onClick={() => { setSendingId(sendingId === ic.id ? null : ic.id); setSendEmail(""); setSendLanguage(locale); }}
                        >
                          <Mail className="h-4 w-4" />
                        </Button>
                        <ActionButton
                          icon={<Trash2 className="h-4 w-4" />}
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
                    <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-border pb-1 pt-4">
                      <div className="min-w-0 flex-1 basis-60">
                        <Input
                          id={`invite-email-${ic.id}`}
                          label={tc("emailAddress")}
                          type="email"
                          placeholder="recipient@example.com"
                          value={sendEmail}
                          onChange={(e) => setSendEmail(e.target.value)}
                        />
                      </div>
                      <LanguageSelect label={tc("emailLanguage")} value={sendLanguage} onChange={setSendLanguage} />
                      <Button
                        className="h-11"
                        loading={sendMutation.isPending}
                        onClick={() => sendMutation.mutate({ id: ic.id, email: sendEmail, language: sendLanguage })}
                      >
                        {t("invites.send")}
                      </Button>
                      <Button className="h-11" variant="ghost" onClick={() => setSendingId(null)}>{tc("cancel")}</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
      )}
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
        <button type="button" onClick={onRemove} className="mt-1 py-1 text-sm font-semibold text-destructive hover:underline">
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

  const { data: config = {}, isLoading } = useAdminConfig();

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
      ...Object.fromEntries(PLANS.flatMap((p) => PLAN_LIMITS.map((l) => [`plan_${p}_${l}`, config[`plan_${p}_${l}`] ?? ""]))),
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
      <SectionHeading title={t("config.title")}>
        {!isLoading && !editing && <Button variant="outline" onClick={handleEdit}>{tc("edit")}</Button>}
      </SectionHeading>
      <Card>
        <CardContent className="px-4 sm:px-6">
          {isLoading ? (
            <div className="h-24 skeleton rounded-lg" />
          ) : editing ? (
            <div className="space-y-6">
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberInput
                  label={t("config.maxFileSize")}
                  value={form.max_file_size_mb}
                  onChange={(e) => setForm(f => ({ ...f, max_file_size_mb: e.target.value }))}
                  suggestions={[50, 100, 200, 500, 1000]}
                />
                <Select
                  label={t("config.registrationMode")}
                  value={form.registration_mode}
                  onChange={(e) => setForm(f => ({ ...f, registration_mode: e.target.value }))}
                >
                  <option value="open">{t("config.registrationOpenOption")}</option>
                  <option value="invite">{t("config.inviteOnly")}</option>
                  <option value="closed">{t("config.registrationClosedOption")}</option>
                </Select>
                <Select
                  label={t("config.loginCheckin")}
                  value={form.login_counts_as_checkin}
                  onChange={(e) => setForm(f => ({ ...f, login_counts_as_checkin: e.target.value }))}
                >
                  <option value="true">{t("config.loginYesOption")}</option>
                  <option value="false">{t("config.loginNoOption")}</option>
                </Select>
                <div className="sm:col-span-2">
                  <NumberInput
                    label={t("config.graceHours")}
                    hint={t("config.graceHint")}
                    value={form.downtime_grace_threshold_hours}
                    onChange={(e) => setForm(f => ({ ...f, downtime_grace_threshold_hours: e.target.value }))}
                    suggestions={[1, 2, 4, 6, 12, 24]}
                  />
                </div>
                <div className="sm:col-span-2">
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
              <h3 className="text-base font-bold text-text-primary">{t("config.planLimits.heading")}</h3>
              <p className="!mt-1 max-w-prose text-sm text-text-secondary">{t("config.planLimits.note")}</p>
              <div className="grid gap-6 sm:grid-cols-2">
                {PLANS.map((p) => (
                  <fieldset key={p} className="space-y-4">
                    <legend className="mb-3 text-sm font-bold text-text-primary">{tc(`plan.names.${p}`)}</legend>
                    {PLAN_LIMITS.map((l) => {
                      const key = `plan_${p}_${l}`;
                      return (
                        <NumberInput
                          key={key}
                          id={key}
                          label={t(`config.planLimits.${l}`)}
                          placeholder={t("config.planLimits.none")}
                          value={form[key]}
                          onChange={(e) => setForm(f => ({ ...f, [key]: e.target.value.trim() }))}
                        />
                      );
                    })}
                  </fieldset>
                ))}
              </div>

              <hr className="border-border" />
              <h3 className="text-base font-bold text-text-primary">{t("config.storageHeading")}</h3>
              <Select
                label={t("config.backend")}
                value={form.storage_backend}
                onChange={(e) => setForm(f => ({ ...f, storage_backend: e.target.value }))}
              >
                <option value="local">{t("config.localDisk")}</option>
                <option value="s3">{t("config.s3Option")}</option>
              </Select>
              {isS3 && (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Input label={t("config.s3Endpoint")} placeholder="s3.amazonaws.com" value={form.s3_endpoint} onChange={(e) => setForm(f => ({ ...f, s3_endpoint: e.target.value }))} />
                  <Input label={t("config.bucket")} placeholder="my-vault-files" value={form.s3_bucket} onChange={(e) => setForm(f => ({ ...f, s3_bucket: e.target.value }))} />
                  <Input label={t("config.region")} placeholder="us-east-1" value={form.s3_region} onChange={(e) => setForm(f => ({ ...f, s3_region: e.target.value }))} />
                  <Input label={t("config.accessKey")} value={form.s3_access_key} onChange={(e) => setForm(f => ({ ...f, s3_access_key: e.target.value }))} />
                  <SecretInput label={t("config.secretKey")} saved={config.s3_secret_key_saved === "true"} value={form.s3_secret_key} onChange={(v) => setForm(f => ({ ...f, s3_secret_key: v }))} onRemove={() => mutation.mutate({ s3_secret_key: "" })} />
                </div>
              )}

              <hr className="border-border" />
              <h3 className="text-base font-bold text-text-primary">{t("config.smtpHeading")}</h3>
              <p className="!mt-1 max-w-prose text-sm text-text-secondary">{t("config.smtpNote")}</p>
              <div className="grid gap-5 sm:grid-cols-2">
                <Input label={t("config.smtpHost")} placeholder="smtp.example.com" value={form.smtp_host_override} onChange={(e) => setForm(f => ({ ...f, smtp_host_override: e.target.value }))} />
                <Input label={t("config.smtpPort")} placeholder="587" value={form.smtp_port_override} onChange={(e) => setForm(f => ({ ...f, smtp_port_override: e.target.value }))} />
                <Input label={t("config.smtpUsername")} placeholder="user@example.com" value={form.smtp_user_override} onChange={(e) => setForm(f => ({ ...f, smtp_user_override: e.target.value }))} />
                <SecretInput label={t("config.smtpPassword")} saved={config.smtp_pass_override_saved === "true"} value={form.smtp_pass_override} onChange={(v) => setForm(f => ({ ...f, smtp_pass_override: v }))} onRemove={() => mutation.mutate({ smtp_pass_override: "" })} />
                <Input label={t("config.fromAddress")} placeholder="noreply@example.com" value={form.smtp_from_override} onChange={(e) => setForm(f => ({ ...f, smtp_from_override: e.target.value }))} />
                <Select
                  label={t("config.tlsMode")}
                  value={form.smtp_tls_override}
                  onChange={(e) => setForm(f => ({ ...f, smtp_tls_override: e.target.value }))}
                >
                  <option value="tls">{t("config.tlsImplicit")}</option>
                  <option value="starttls">{t("config.starttls")}</option>
                  <option value="none">{t("config.tlsNone")}</option>
                </Select>
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setEditing(false)}>{tc("cancel")}</Button>
                <Button loading={mutation.isPending} onClick={handleSave}>{tc("save")}</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <DetailList>
                <Detail label={t("config.maxUpload")}>{config.max_file_size_mb ?? "—"} MB</Detail>
                <Detail label={t("config.registration")}>
                  {config.registration_mode === "open" ? t("config.open")
                    : config.registration_mode === "closed" ? t("config.closed")
                    : t("config.inviteOnly")}
                </Detail>
                <Detail label={t("config.loginCheckin")}>
                  {(config.login_counts_as_checkin ?? "true") === "false" ? t("config.loginNo") : t("config.loginYes")}
                </Detail>
                {PLANS.map((p) => (
                  <Detail key={p} label={tc("plan.title", { name: tc(`plan.names.${p}`) })}>
                    <ul>
                      {PLAN_LIMITS.map((l) => (
                        <li key={l}>{t(`config.planLimits.${l}`)}: {config[`plan_${p}_${l}`] || t("config.planLimits.none")}</li>
                      ))}
                    </ul>
                  </Detail>
                ))}
                <Detail label={t("config.graceThreshold")}>
                  {t("config.graceValue", { count: Number(config.downtime_grace_threshold_hours ?? "1") })}
                </Detail>
                <Detail label={t("config.cascadeWindow")}>
                  {t("config.cascadeValue", { count: Number(config.cascade_window_default ?? "14") })}
                </Detail>
              </DetailList>
              <hr className="border-border" />
              <div className="space-y-4">
                <h3 className="text-base font-bold text-text-primary">{t("config.storageHeading")}</h3>
                <DetailList>
                  <Detail label={t("config.storageBackend")}>{config.storage_backend === "s3" ? t("config.s3Compatible") : t("config.localDisk")}</Detail>
                  {config.storage_backend === "s3" && config.s3_bucket && (
                    <Detail label={t("config.s3Bucket")}>{config.s3_bucket}</Detail>
                  )}
                </DetailList>
                <Button variant="outline" loading={testingStorage} onClick={handleTestStorage}>{t("config.testStorage")}</Button>
              </div>
              <hr className="border-border" />
              <div className="space-y-4">
                <h3 className="text-base font-bold text-text-primary">SMTP</h3>
                {config.smtp_host_override ? (
                  <DetailList>
                    <Detail label={t("config.host")}>{`${config.smtp_host_override}${config.smtp_port_override ? `:${config.smtp_port_override}` : ""}`}</Detail>
                    <Detail label={t("config.from")}>{config.smtp_from_override || "—"}</Detail>
                    <Detail label={t("config.tlsMode")}>{config.smtp_tls_override || "starttls"}</Detail>
                  </DetailList>
                ) : (
                  <p className="text-sm text-text-secondary">{t("config.noOverrides")}</p>
                )}
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-0 max-w-md flex-1 basis-60">
                    <Input
                      label={t("config.testSmtpLabel")}
                      type="email"
                      placeholder="you@example.com"
                      value={smtpTestEmail}
                      onChange={(e) => setSmtpTestEmail(e.target.value)}
                    />
                  </div>
                  <Button variant="outline" className="h-11" loading={testingSmtp} onClick={handleTestSMTP}>
                    {t("config.sendTest")}
                  </Button>
                </div>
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
      <SectionHeading title={t("branding.title")}>
        {!isLoading && !editing && <Button variant="outline" onClick={handleEdit}>{tc("edit")}</Button>}
      </SectionHeading>
      <Card>
        <CardContent className="px-4 sm:px-6">
          {isLoading ? <div className="h-16 skeleton rounded-lg" /> : editing ? (
            <div className="space-y-4">
              <div className="grid gap-5 sm:grid-cols-2">
                <Input
                  label={t("branding.appNameOverride")}
                  placeholder={DEFAULT_APP_NAME}
                  hint={t("branding.appNameHint")}
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                />
                <div className="flex items-end gap-3 self-start">
                  <div className="min-w-0 flex-1">
                    <Input
                      label={t("branding.accentColor")}
                      placeholder={DEFAULT_ACCENT_COLOR}
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                    />
                  </div>
                  <input
                    type="color"
                    aria-label={t("branding.accentColor")}
                    value={accentColor || DEFAULT_ACCENT_COLOR}
                    onChange={(e) => setAccentColor(e.target.value)}
                    className="h-11 w-14 cursor-pointer rounded-md border border-border bg-surface p-1"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setEditing(false)}>{tc("cancel")}</Button>
                <Button loading={mutation.isPending} onClick={() => mutation.mutate({ app_name_override: appName, app_accent_color: accentColor })}>
                  {tc("save")}
                </Button>
              </div>
            </div>
          ) : (
            <DetailList>
              <Detail label={t("branding.appName")}>{config.app_name_override || t("branding.defaultValue", { value: DEFAULT_APP_NAME })}</Detail>
              <Detail label={t("branding.accentColor")}>
                <span className="flex items-center gap-2 font-mono">
                  <span className="h-5 w-5 flex-shrink-0 rounded border border-border" style={{ background: config.app_accent_color || DEFAULT_ACCENT_COLOR }} />
                  {config.app_accent_color || t("branding.defaultValue", { value: DEFAULT_ACCENT_COLOR })}
                </span>
              </Detail>
            </DetailList>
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
      <SectionHeading title={t("queue.title")}>
        <Select aria-label={t("columns.status")} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">{t("queue.filter.all")}</option>
          <option value="pending">{t("queue.filter.pending")}</option>
          <option value="sent">{t("queue.filter.sent")}</option>
          <option value="failed">{t("queue.filter.failed")}</option>
        </Select>
      </SectionHeading>
      <TableFrame>
          {isLoading ? <div className="skeleton m-4 h-32 rounded-lg" /> : entries.length === 0 ? (
            <p className="px-5 py-6 text-sm text-text-secondary">{t("queue.empty")}</p>
          ) : (
            <table className="w-full min-w-[44rem] text-sm">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="px-4 py-3.5 text-left font-medium">{t("queue.columns.to")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("queue.columns.template")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("columns.status")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("queue.columns.attempts")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("queue.columns.sent")}</th>
                  <th className="px-4 py-3.5 text-right font-medium">{t("columns.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b border-border last:border-0 hover:bg-surface-muted">
                    <td className="px-4 py-3.5 text-text-primary">{e.to_email}</td>
                    <td className="px-4 py-3.5 font-mono text-text-secondary">{e.template_name}</td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={e.status} />
                    </td>
                    <td className="px-4 py-3.5 text-text-secondary">{e.attempts}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-text-muted">{formatDate(e.created_at)}</td>
                    <td className="px-4 py-3.5 text-right">
                      {e.status === "failed" && (
                        <ActionButton
                          icon={<RefreshCw className="h-4 w-4" />}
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
      </TableFrame>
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
      <SectionHeading title={t("audit.title")}>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={t("audit.filterPlaceholder")}
            placeholder={t("audit.filterPlaceholder")}
            value={eventFilter}
            onChange={(e) => { setEventFilter(e.target.value); setPage(0); }}
            className="w-60"
          />
          <Button variant="outline" className="h-11" loading={exporting} onClick={handleExport}>
            <Download className="h-4 w-4" aria-hidden /> {t("audit.exportCsv")}
          </Button>
        </div>
      </SectionHeading>
      <TableFrame>
          {isLoading ? <div className="skeleton m-4 h-32 rounded-lg" /> : entries.length === 0 ? (
            <p className="px-5 py-6 text-sm text-text-secondary">{t("audit.empty")}</p>
          ) : (
            <table className="w-full min-w-[44rem] text-sm">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="px-4 py-3.5 text-left font-medium">{t("audit.columns.event")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("audit.columns.userId")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("audit.columns.ip")}</th>
                  <th className="px-4 py-3.5 text-left font-medium">{t("audit.columns.time")}</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b border-border last:border-0 hover:bg-surface-muted">
                    <td className="px-4 py-3.5 font-mono text-text-primary">{e.event_type}</td>
                    <td className="px-4 py-3.5 font-mono text-text-muted">{e.user_id?.slice(0, 8)}…</td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-text-muted">{e.ip_address}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap text-text-muted">{formatDate(e.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </TableFrame>
      {total > limit && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-text-secondary">
          <span>{t("showing", { from: page * limit + 1, to: Math.min((page + 1) * limit, total), total })}</span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page === 0} onClick={() => setPage(p => p - 1)}>{t("previous")}</Button>
            <Button variant="outline" disabled={(page + 1) * limit >= total} onClick={() => setPage(p => p + 1)}>{t("next")}</Button>
          </div>
        </div>
      )}
    </section>
  );
}

// ── Shared components ─────────────────────────────────────────────────────

function TableFrame({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto rounded-lg border border-border bg-surface">{children}</div>;
}

function StatusBadge({ status }: { status: string }) {
  return <Badge tone={status === "sent" ? "success" : status === "failed" ? "danger" : "warning"}>{status}</Badge>;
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
    <Button
      size="icon"
      variant="ghost"
      onClick={onClick}
      disabled={loading}
      title={label}
      aria-label={label}
      className={cn(destructive && "hover:bg-destructive-50 hover:text-destructive")}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
    </Button>
  );
}
