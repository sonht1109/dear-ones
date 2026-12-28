"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, APIError } from "@/lib/api";
import { useFormat } from "@/i18n/use-format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { toast } from "@/components/ui/toaster";

const MAX_NOTE_LENGTH = 500;

/** The server checks each limit too. Without an answer, the pages work as if there is no limit. */
export function usePlan() {
  return useQuery({ queryKey: ["plan"], queryFn: () => api.getPlan() }).data;
}

export function isLimitReached(limit: number | undefined, count: number): boolean {
  return limit !== undefined && limit >= 0 && count >= limit;
}

/** This can be inside another form, so it must not have a form element or a submit button. */
export function UpgradeRequest() {
  const t = useTranslations("common.plan");
  const tc = useTranslations("common");
  const { formatDate } = useFormat();
  const queryClient = useQueryClient();
  const plan = usePlan();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");

  const mutation = useMutation({
    mutationFn: () => api.requestPlan(note),
    onSuccess: (info) => {
      queryClient.setQueryData(["plan"], info);
      setOpen(false);
      setNote("");
      toast({ title: t("requestSent"), variant: "success" });
    },
    onError: (err) => {
      toast({ title: err instanceof APIError ? err.message : t("requestFailed"), variant: "destructive" });
    },
  });

  if (!plan?.limited || plan.plan === "plus") return null;
  if (plan.requested_at) return <p className="max-w-prose text-sm">{t("requested", { date: formatDate(plan.requested_at) })}</p>;
  if (!open) {
    return <Button type="button" variant="outline" onClick={() => setOpen(true)}>{t("request")}</Button>;
  }
  return (
    <div className="w-full max-w-xl space-y-3">
      <Textarea
        label={t("note")}
        placeholder={t("notePlaceholder")}
        maxLength={MAX_NOTE_LENGTH}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" loading={mutation.isPending} onClick={() => mutation.mutate()}>{t("send")}</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
      </div>
    </div>
  );
}

export function PlanLimitNotice({ limit }: { limit: "vaults" | "beneficiaries" | "files" }) {
  const t = useTranslations("common.plan");
  return (
    <Notice title={t(`reached.${limit}`)}>
      <div className="space-y-3">
        <p>{t("reached.keep")}</p>
        <UpgradeRequest />
      </div>
    </Notice>
  );
}
