import { useTranslations } from "next-intl";
import { SOURCE_URL, UPSTREAM_URL } from "@/lib/brand";
import { cn } from "@/lib/utils";

const linkClass = "underline underline-offset-2 hover:text-text-secondary transition-colors";

export function SourceNotice({ className }: { className?: string }) {
  const t = useTranslations("common");
  return (
    <p className={cn("text-center text-xs text-text-muted", className)}>
      {t.rich("basedOn", {
        link: (chunks) => (
          <a href={UPSTREAM_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>{chunks}</a>
        ),
      })}
      {" · "}
      <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
        {t("sourceCode")}
      </a>
    </p>
  );
}
