"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { LockKeyhole as Vault, Pencil, Plus, Trash2 } from "lucide-react";
import { api, APIError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, listClass, PageHeader } from "@/components/ui/page";
import { isLimitReached, PlanLimitNotice, usePlan } from "@/components/plan";
import { toast } from "@/components/ui/toaster";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { getMEK } from "@/lib/crypto";
import * as crypto from "@/lib/crypto";
import type { Vault as VaultType } from "@/types";

const makeCreateVaultSchema = (nameRequired: string, tooLong: (max: number) => string) =>
  z.object({
    name: z.string().min(1, nameRequired).max(100, tooLong(100)),
    description: z.string().max(500, tooLong(500)).optional(),
  });

type CreateVaultForm = z.infer<ReturnType<typeof makeCreateVaultSchema>>;

export default function VaultsPage() {
  const t = useTranslations("vaults");
  const [showCreate, setShowCreate] = useState(false);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["vaults"],
    queryFn: () => api.listVaults() as Promise<VaultType[]>,
  });

  const vaults = data ?? [];
  const limitReached = isLimitReached(usePlan()?.limits.max_vaults, vaults.length);

  return (
    <div className="space-y-8">
      <PageHeader title={t("title")} subtitle={t("subtitle")}>
        <Button disabled={limitReached} onClick={() => setShowCreate(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("newVault")}
        </Button>
      </PageHeader>

      {limitReached && <PlanLimitNotice limit="vaults" />}

      {showCreate && !limitReached && (
        <CreateVaultForm
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            queryClient.invalidateQueries({ queryKey: ["vaults"] });
          }}
        />
      )}

      {isLoading ? (
        <VaultListSkeleton />
      ) : vaults.length === 0 ? (
        !showCreate && (
          <EmptyState
            title={t("empty.title")}
            action={<Button onClick={() => setShowCreate(true)}>{t("empty.cta")}</Button>}
          >
            {t("empty.body")}
          </EmptyState>
        )
      ) : (
        <ul className={listClass}>
          {vaults.map((vault) => <VaultRow key={vault.id} vault={vault} />)}
        </ul>
      )}
    </div>
  );
}

function CreateVaultForm({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useTranslations("vaults");
  const tc = useTranslations("common");
  const schema = useMemo(
    () => makeCreateVaultSchema(tc("nameRequired"), (max) => t("form.tooLong", { max })),
    [t, tc]
  );
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateVaultForm>({
    resolver: zodResolver(schema),
  });

  const mutation = useMutation({
    mutationFn: async (data: CreateVaultForm) => {
      const mek = getMEK();
      if (!mek) throw new Error(t("form.sessionExpired"));

      const cek = await crypto.generateCEK();
      const cekEnvelope = await crypto.wrapCEK(cek, mek);

      return api.createVault({
        name: data.name,
        description: data.description,
        cek_envelope: cekEnvelope,
      });
    },
    onSuccess: () => {
      toast({ title: t("form.created"), variant: "success" });
      onCreated();
    },
    onError: (err) => {
      const msg = err instanceof APIError ? err.message : (err as Error).message;
      toast({ title: msg, variant: "destructive" });
    },
  });

  return (
    <Card>
      <CardContent>
        <h2 className="mb-5 text-lg font-bold text-text-primary">{t("newVault")}</h2>
        <form
          onSubmit={handleSubmit((d) => mutation.mutate(d))}
          className="space-y-5"
        >
          <Input
            label={tc("name")}
            placeholder={t("form.namePlaceholder")}
            error={errors.name?.message}
            {...register("name")}
          />
          <Input
            label={t("form.description")}
            placeholder={t("form.descriptionPlaceholder")}
            error={errors.description?.message}
            {...register("description")}
          />
          <div className="flex gap-2 justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              {tc("cancel")}
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              {t("form.submit")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function VaultRow({ vault }: { vault: VaultType }) {
  const t = useTranslations("vaults");
  const tc = useTranslations("common");
  const queryClient = useQueryClient();

  const deleteMutation = useMutation({
    mutationFn: () => api.deleteVault(vault.id),
    onSuccess: () => {
      toast({ title: t("card.deleted"), variant: "default" });
      queryClient.invalidateQueries({ queryKey: ["vaults"] });
    },
    onError: (err) => {
      const msg = err instanceof APIError ? err.message : t("card.deleteFailed");
      toast({ title: msg, variant: "destructive" });
    },
  });

  const handleDelete = () => {
    if (confirm(t("card.deleteConfirm", { name: vault.name }))) {
      deleteMutation.mutate();
    }
  };

  return (
    <li className="flex items-center gap-1 pr-2 transition-colors hover:bg-surface-muted sm:pr-3">
      <Link href={`/vaults/${vault.id}`} className="flex min-w-0 flex-1 items-center gap-4 py-4 pl-4 sm:pl-5">
        <Vault className="h-5 w-5 flex-shrink-0 text-primary" aria-hidden />
        <span className="min-w-0">
          <span className="block text-base font-semibold text-text-primary [overflow-wrap:anywhere]">{vault.name}</span>
          {vault.description && (
            <span className="block text-sm text-text-muted [overflow-wrap:anywhere]">{vault.description}</span>
          )}
        </span>
      </Link>
      <Button asChild size="icon" variant="ghost">
        <Link href={`/vaults/${vault.id}?edit=true`} aria-label={`${tc("edit")}: ${vault.name}`} title={tc("edit")}>
          <Pencil className="h-4 w-4" aria-hidden />
        </Link>
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className="hover:bg-destructive-50 hover:text-destructive"
        aria-label={`${tc("delete")}: ${vault.name}`}
        title={tc("delete")}
        disabled={deleteMutation.isPending}
        onClick={handleDelete}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </Button>
    </li>
  );
}

function VaultListSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3].map((i) => (
        <div key={i} className="skeleton h-20 rounded-lg" />
      ))}
    </div>
  );
}
