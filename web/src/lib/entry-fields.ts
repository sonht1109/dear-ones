import type { useTranslations } from "next-intl";
import type { EntryType } from "@/types";

export interface FieldDef {
  key: string;
  label: string;
  type: string;
  placeholder: string;
}

type EntriesText = ReturnType<typeof useTranslations<"entries">>;

/** The form and the views use this order. The texts are in locales/<language>/entries.json. */
export const ENTRY_FIELDS: Record<EntryType, Record<string, "text" | "password" | "textarea">> = {
  contact: { relationship: "text", phone: "text", email: "text", address: "text", notes: "textarea" },
  login: { username: "text", password: "password", url: "text", notes: "textarea" },
  note: { content: "textarea" },
  file: { description: "textarea" },
  financial: { institution: "text", account_number: "text", account_type: "text", routing_number: "text", online_username: "text", online_password: "password", notes: "textarea" },
  card: { cardholder_name: "text", card_number: "text", expiration: "text", cvv: "text", pin: "password", bank: "text", card_type: "text", notes: "textarea" },
  identity: { doc_type: "text", doc_number: "text", issuing_country: "text", issue_date: "text", expiry_date: "text", notes: "textarea" },
  crypto: { wallet_name: "text", seed_phrase: "textarea", notes: "textarea" },
  custom: { category: "text", details: "textarea" },
};

export function getFieldsForType(type: EntryType, t: EntriesText): FieldDef[] {
  const known = type in ENTRY_FIELDS ? type : "custom";
  // A test checks that each of these texts exists.
  const text = t as unknown as (key: string) => string;
  return Object.entries(ENTRY_FIELDS[known]).map(([key, inputType]) => ({
    key,
    type: inputType,
    label: text(`fields.${known}.${key}.label`),
    placeholder: text(`fields.${known}.${key}.placeholder`),
  }));
}

export interface EntryField {
  key: string;
  label: string;
  value: string;
  href?: string;
  isLongText?: boolean;
}

function toHref(key: string, value: string): string | undefined {
  if (key !== "url") return undefined;
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

/** The fields of a decrypted entry that have a value, in the order of the form. */
export function getEntryFields(type: EntryType, data: Record<string, string>, t: EntriesText): EntryField[] {
  const fields: EntryField[] = getFieldsForType(type, t).map((f) => ({
    key: f.key,
    label: f.label,
    value: data[f.key] ?? "",
    href: toHref(f.key, data[f.key] ?? ""),
    isLongText: f.type === "textarea",
  }));
  return [...fields, ...parseCustomFields(data).map((f, i) => ({ key: `custom-${i}`, ...f }))]
    .filter((f) => f.value);
}

export function parseCustomFields(data: Record<string, string>): Array<{ label: string; value: string }> {
  if (!data.custom_fields) return [];
  try {
    return JSON.parse(data.custom_fields) as Array<{ label: string; value: string }>;
  } catch {
    return [];
  }
}
