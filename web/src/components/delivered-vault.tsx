import { useState, type ReactNode } from "react";
import DOMPurify from "dompurify";
import { ChevronDown, Heart } from "lucide-react";
import { useTranslations } from "next-intl";
import { EntryContent } from "@/components/entry-content";
import { EntryTypeIcon } from "@/components/entry-type-icon";
import type { ReadPart } from "@/lib/files";
import { cn } from "@/lib/utils";

const GROUPS = [
  { type: "contact", label: "groups.contact" },
  { type: "login", label: "groups.login" },
  { type: "financial", label: "groups.financial" },
  { type: "card", label: "groups.card" },
  { type: "identity", label: "groups.identity" },
  { type: "crypto", label: "groups.crypto" },
  { type: "file", label: "groups.file" },
  { type: "note", label: "groups.note" },
  { type: "custom", label: "groups.other" },
] as const;

const KNOWN_TYPES = new Set<string>(GROUPS.map((g) => g.type));

interface DeliveredVaultProps {
  name: string;
  description?: string | null;
  message: string | null;
  entries: { id: string; entry_type: string }[];
  decryptedEntries: Record<string, object>;
  cek: Uint8Array;
  readPart: ReadPart;
  /** Shows the contents of all entries. */
  printing: boolean;
  /** Shows between the message and the entries. */
  children?: ReactNode;
}

/** The recipient page and the preview of the owner both use this view, so that the preview is always correct. */
export function DeliveredVault({
  name, description, message, entries, decryptedEntries, cek, readPart, printing, children,
}: DeliveredVaultProps) {
  const t = useTranslations("portal");
  const [openEntries, setOpenEntries] = useState<ReadonlySet<string>>(new Set());

  const groups = GROUPS
    .map((g) => ({
      ...g,
      items: entries.filter((e) => e.entry_type === g.type || (g.type === "custom" && !KNOWN_TYPES.has(e.entry_type))),
    }))
    .filter((g) => g.items.length > 0);

  const toggle = (id: string) =>
    setOpenEntries((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-text-primary [overflow-wrap:anywhere] sm:text-3xl">{name}</h1>
        {description && <p className="mt-2 max-w-[65ch] text-base text-text-secondary">{description}</p>}
      </div>

      {message && (
        <section className="rounded-lg border border-border bg-surface px-5 py-6 sm:px-8 sm:py-7">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-text-secondary">
            <Heart className="h-4 w-4 fill-accent text-accent" aria-hidden />
            {t("delivery.message")}
          </h2>
          <div
            className="prose-sm mt-4 max-w-[65ch] text-base text-text-primary [overflow-wrap:anywhere]"
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(message) }}
          />
        </section>
      )}

      {children}

      {entries.length === 0 ? (
        <p className="rounded-lg border border-border bg-surface px-5 py-8 text-center text-base text-text-secondary">
          {t("delivery.empty")}
        </p>
      ) : (
        <div className="space-y-6">
          <p className="text-sm text-text-muted">
            {t("delivery.summary", { items: entries.length, groups: groups.length })}
          </p>
          {groups.map((group) => (
            <section key={group.type}>
              <h2 className="mb-3 flex items-center gap-2.5 text-lg font-bold text-text-primary">
                <EntryTypeIcon type={group.type} />
                {t(group.label)}
                <span className="font-medium text-text-muted">{group.items.length}</span>
              </h2>
              <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
                {group.items.map((entry) => {
                  const data = decryptedEntries[entry.id] as Record<string, string> | undefined;
                  const open = printing || openEntries.has(entry.id);
                  return (
                    <li key={entry.id}>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => toggle(entry.id)}
                        className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-muted focus-visible:-outline-offset-2"
                      >
                        <span className="min-w-0 text-base font-semibold text-text-primary [overflow-wrap:anywhere]">
                          {data?.title || t(group.label)}
                        </span>
                        <ChevronDown
                          className={cn("h-5 w-5 flex-shrink-0 text-text-muted transition-transform print:hidden", open && "rotate-180")}
                          aria-hidden
                        />
                      </button>
                      {open && data && (
                        <div className="space-y-4 border-t border-border px-4 py-4">
                          <EntryContent type={entry.entry_type} data={data} cek={cek} readPart={readPart} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
