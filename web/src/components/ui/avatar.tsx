import { cn } from "@/lib/utils";

export function Avatar({ name, photo, className }: { name: string; photo?: string | null; className?: string }) {
  return (
    <span
      className={cn(
        "flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-100 text-base font-bold text-primary-700",
        className
      )}
      aria-hidden
    >
      {photo
        ? <img src={photo} alt="" className="h-full w-full object-cover" /> // eslint-disable-line @next/next/no-img-element
        : name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
