import { useTranslations } from "next-intl";
import { AttachmentList } from "@/components/attachments";
import { getEntryFields } from "@/lib/entry-fields";
import { parseAttachments, type ReadPart } from "@/lib/files";
import { cn } from "@/lib/utils";
import type { EntryType } from "@/types";

export function EntryFields({ type, data }: { type: string; data: Record<string, string> }) {
  const t = useTranslations("entries");
  return (
    <>
      {getEntryFields(type as EntryType, data, t).map((f) => (
        <div key={f.key}>
          <p className="text-xs font-medium text-text-muted">{f.label}</p>
          {f.href ? (
            <a href={f.href} target="_blank" rel="noopener noreferrer" className="text-sm text-primary mt-0.5 break-all hover:underline">
              {f.value}
            </a>
          ) : (
            <p className={cn("text-sm text-text-primary mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]", !f.isLongText && "font-mono select-all")}>
              {f.value}
            </p>
          )}
        </div>
      ))}
    </>
  );
}

/** The owner, the preview and the recipient all use this view, so that they see the same data. */
export function EntryContent({ type, data, cek, readPart }: {
  type: string;
  data: Record<string, string>;
  cek: Uint8Array;
  readPart: ReadPart;
}) {
  if (data._error) return <p className="text-sm text-destructive">{data._error}</p>;
  const attachments = parseAttachments(data);
  return (
    <>
      <EntryFields type={type} data={data} />
      {attachments.length > 0 && <AttachmentList attachments={attachments} cek={cek} readPart={readPart} />}
    </>
  );
}
