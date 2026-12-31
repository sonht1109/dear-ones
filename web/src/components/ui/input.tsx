import * as React from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { InfoTip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const fieldClass = cn(
  "w-full rounded-md border border-border bg-surface px-3 text-sm text-text-primary placeholder:text-text-muted",
  "transition-colors duration-200",
  "focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-1 focus:ring-offset-background",
  "disabled:cursor-not-allowed disabled:opacity-50"
);

interface FieldProps {
  id: string;
  label?: string;
  /** The text of the info button next to the label. */
  info?: string;
  hint?: React.ReactNode;
  error?: string;
  children: React.ReactNode;
}

function Field({ id, label, info, hint, error, children }: FieldProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {label && (
        <div className="flex items-center gap-0.5">
          <label htmlFor={id} className="text-sm font-medium text-text-primary">{label}</label>
          {info && <InfoTip label={label} content={info} />}
        </div>
      )}
      {children}
      {hint && !error && <p id={`${id}-note`} className="text-xs text-text-muted">{hint}</p>}
      {error && <p id={`${id}-note`} className="text-xs text-destructive-700" role="alert">{error}</p>}
    </div>
  );
}

type Extra = Pick<FieldProps, "label" | "info" | "hint" | "error">;

const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & Extra>(
  ({ label, info, hint, error, id, className, ...props }, ref) => {
    const ownId = React.useId();
    const fieldId = id ?? ownId;
    return (
      <Field id={fieldId} label={label} info={info} hint={hint} error={error}>
        <div className="relative">
          <select
            ref={ref}
            id={fieldId}
            aria-invalid={error ? true : undefined}
            aria-describedby={hint || error ? `${fieldId}-note` : undefined}
            className={cn(fieldClass, "h-11 appearance-none truncate pr-11", error && "border-destructive focus:ring-destructive", className)}
            {...props}
          />
          <ChevronDown className="pointer-events-none absolute right-3.5 top-3.5 h-4 w-4 text-text-muted" aria-hidden />
        </div>
      </Field>
    );
  }
);
Select.displayName = "Select";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & Extra>(
  ({ label, info, hint, error, id, className, ...props }, ref) => {
    const ownId = React.useId();
    const fieldId = id ?? ownId;
    return (
      <Field id={fieldId} label={label} info={info} hint={hint} error={error}>
        <textarea
          ref={ref}
          id={fieldId}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint || error ? `${fieldId}-note` : undefined}
          className={cn(fieldClass, "min-h-24 resize-y py-2.5", error && "border-destructive focus:ring-destructive", className)}
          {...props}
        />
      </Field>
    );
  }
);
Textarea.displayName = "Textarea";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  info?: string;
  hint?: string;
  error?: string;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, label, info, hint, error, id, ...props }, ref) => {
    const ownId = React.useId();
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, "-") ?? ownId;
    return (
      <Field id={inputId} label={label} info={info} hint={hint} error={error}>
        <input
          type={type}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint || error ? `${inputId}-note` : undefined}
          className={cn(fieldClass, "h-11", error && "border-destructive focus:ring-destructive", className)}
          ref={ref}
          {...props}
        />
      </Field>
    );
  }
);
Input.displayName = "Input";

// Password input with show/hide toggle
const PasswordInput = React.forwardRef<HTMLInputElement, InputProps>(
  (props, ref) => {
    const t = useTranslations("common");
    const [show, setShow] = React.useState(false);
    return (
      <div className="relative">
        <Input
          {...props}
          type={show ? "text" : "password"}
          ref={ref}
          className={cn("pr-11", props.className)}
        />
        <button
          type="button"
          className={cn("absolute right-0 flex h-11 w-11 items-center justify-center text-text-muted hover:text-text-secondary transition-colors", props.label ? "top-7" : "top-0")}
          onClick={() => setShow(!show)}
          aria-label={show ? t("hidePassword") : t("showPassword")}
          tabIndex={-1}
        >
          {show ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
              <line x1="1" y1="1" x2="23" y2="23"/>
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
          )}
        </button>
      </div>
    );
  }
);
PasswordInput.displayName = "PasswordInput";

function calcStrength(pw: string) {
  let score = 0;
  if (pw.length >= 12) score++;
  if (pw.length >= 16) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  if (score <= 1) return { score: 1, label: "strength.weak", color: "bg-destructive" } as const;
  if (score === 2) return { score: 2, label: "strength.fair", color: "bg-warning-500" } as const;
  if (score === 3) return { score: 3, label: "strength.good", color: "bg-primary" } as const;
  return { score: 4, label: "strength.strong", color: "bg-success-600" } as const;
}

function PasswordStrengthMeter({ value }: { value: string }) {
  const t = useTranslations("common");
  const { score, label, color } = calcStrength(value);
  if (!value) return null;
  return (
    <div className="mt-2 space-y-1">
      <div className="flex gap-1">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors duration-200 ${score >= i ? color : "bg-border"}`}
          />
        ))}
      </div>
      <p className="text-xs text-text-muted">{t(label)}</p>
    </div>
  );
}

// Number input — hides native spinners, shows a scrollable suggestions dropdown
interface NumberInputProps extends Omit<InputProps, "type"> {
  suggestions?: number[];
  formatSuggestion?: (value: number) => string;
}

const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  ({ suggestions = [], formatSuggestion = String, label, info, hint, error, id, className, ...props }, ref) => {
    const [open, setOpen] = React.useState(false);
    const wrapperRef = React.useRef<HTMLDivElement>(null);
    const inputRef = React.useRef<HTMLInputElement>(null);
    // The parent can pass a function ref, which has no `current` value.
    React.useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);
    const ownId = React.useId();
    const inputId = id ?? label?.toLowerCase().replace(/\s+/g, "-") ?? ownId;

    React.useEffect(() => {
      if (!open) return;
      const handler = (e: MouseEvent) => {
        if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
          setOpen(false);
        }
      };
      document.addEventListener("mousedown", handler);
      return () => document.removeEventListener("mousedown", handler);
    }, [open]);

    const handleSelect = (value: number) => {
      const input = inputRef.current;
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, String(value));
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      setOpen(false);
    };

    return (
      <Field id={inputId} label={label} info={info} hint={hint} error={error}>
        <div ref={wrapperRef} className="relative">
          <input
            {...props}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            id={inputId}
            ref={inputRef}
            aria-invalid={error ? true : undefined}
            aria-describedby={hint || error ? `${inputId}-note` : undefined}
            className={cn(
              fieldClass,
              "h-11",
              suggestions.length > 0 && "pr-11",
              error && "border-destructive focus:ring-destructive",
              className
            )}
          />
          {suggestions.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setOpen((o) => !o)}
              className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-text-muted hover:text-text-secondary"
            >
              <ChevronDown className="h-4 w-4" aria-hidden />
            </button>
          )}
          {open && (
            <div className="absolute z-50 mt-1 w-full max-h-48 overflow-y-auto rounded-md border border-border bg-surface shadow-md">
              {suggestions.map((v) => (
                <button
                  key={v}
                  type="button"
                  className="w-full px-3 py-2.5 text-left text-sm hover:bg-surface-muted text-text-primary"
                  onMouseDown={(e) => { e.preventDefault(); handleSelect(v); }}
                >
                  {formatSuggestion(v)}
                </button>
              ))}
            </div>
          )}
        </div>
      </Field>
    );
  }
);
NumberInput.displayName = "NumberInput";

export { Input, Select, Textarea, PasswordInput, PasswordStrengthMeter, NumberInput };
