import { SOURCE_URL, UPSTREAM_URL } from "@/lib/brand";
import { cn } from "@/lib/utils";

const linkClass = "underline underline-offset-2 hover:text-text-secondary transition-colors";

export function SourceNotice({ className }: { className?: string }) {
  return (
    <p className={cn("text-center text-xs text-text-muted", className)}>
      Based on{" "}
      <a href={UPSTREAM_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
        P.S. Vault
      </a>
      {" · "}
      <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className={linkClass}>
        Source code (AGPL-3.0)
      </a>
    </p>
  );
}
