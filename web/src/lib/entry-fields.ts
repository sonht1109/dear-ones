import type { EntryType } from "@/types";

export interface FieldDef {
  key: string;
  label: string;
  type: string;
  placeholder: string;
}

export function getFieldsForType(type: EntryType): FieldDef[] {
  switch (type) {
    case "contact":
      return [
        { key: "relationship", label: "Relationship / Role", type: "text", placeholder: "e.g. Family doctor, Attorney, Work manager" },
        { key: "phone", label: "Phone number", type: "text", placeholder: "e.g. (555) 123-4567" },
        { key: "email", label: "Email", type: "text", placeholder: "e.g. sarah@example.com" },
        { key: "address", label: "Address", type: "text", placeholder: "e.g. 123 Main St, City, State" },
        { key: "notes", label: "Notes", type: "textarea", placeholder: "Any additional context..." },
      ];
    case "login":
      return [
        { key: "username", label: "Username / Email", type: "text", placeholder: "user@example.com" },
        { key: "password", label: "Password", type: "password", placeholder: "••••••••" },
        { key: "url", label: "Website URL", type: "text", placeholder: "example.com or http://192.168.1.1" },
        { key: "notes", label: "Notes", type: "textarea", placeholder: "Any additional info..." },
      ];
    case "note":
      return [
        { key: "content", label: "Content", type: "textarea", placeholder: "Write your note here..." },
      ];
    case "file":
      return [
        { key: "description", label: "Description", type: "textarea", placeholder: "What is this? Where can the original be found?" },
      ];
    case "financial":
      return [
        { key: "institution", label: "Institution", type: "text", placeholder: "e.g. Chase Bank" },
        { key: "account_number", label: "Account number", type: "text", placeholder: "****1234" },
        { key: "account_type", label: "Account type", type: "text", placeholder: "e.g. Checking, Savings, Brokerage" },
        { key: "routing_number", label: "Routing number", type: "text", placeholder: "e.g. 021000021" },
        { key: "online_username", label: "Online username / email", type: "text", placeholder: "user@example.com" },
        { key: "online_password", label: "Online password", type: "password", placeholder: "••••••••" },
        { key: "notes", label: "Notes", type: "textarea", placeholder: "Access instructions, contact info..." },
      ];
    case "card":
      return [
        { key: "cardholder_name", label: "Cardholder name", type: "text", placeholder: "Jane Smith" },
        { key: "card_number", label: "Card number", type: "text", placeholder: "1234 5678 9012 3456" },
        { key: "expiration", label: "Expiration date", type: "text", placeholder: "MM/YY" },
        { key: "cvv", label: "CVV", type: "text", placeholder: "123" },
        { key: "pin", label: "PIN", type: "password", placeholder: "••••" },
        { key: "bank", label: "Issuing bank", type: "text", placeholder: "e.g. Chase, Amex, Capital One" },
        { key: "card_type", label: "Card type", type: "text", placeholder: "e.g. Visa, Mastercard, Amex" },
        { key: "notes", label: "Notes", type: "textarea", placeholder: "Any additional info..." },
      ];
    case "identity":
      return [
        { key: "doc_type",        label: "Document type",    type: "text", placeholder: "e.g. Passport, Driver's License, National ID" },
        { key: "doc_number",      label: "Document number",  type: "text", placeholder: "e.g. A12345678" },
        { key: "issuing_country", label: "Issuing country / state", type: "text", placeholder: "e.g. United States, California" },
        { key: "issue_date",      label: "Issue date",       type: "text", placeholder: "e.g. 2020-03-15" },
        { key: "expiry_date",     label: "Expiry date",      type: "text", placeholder: "e.g. 2030-03-14" },
        { key: "notes",           label: "Notes",            type: "textarea", placeholder: "Storage location, renewal reminders, etc." },
      ];
    case "crypto":
      return [
        { key: "wallet_name", label: "Wallet / Exchange", type: "text", placeholder: "e.g. Coinbase, hardware wallet" },
        { key: "seed_phrase", label: "Seed phrase", type: "textarea", placeholder: "12 or 24 word seed phrase..." },
        { key: "notes", label: "Notes", type: "textarea", placeholder: "Access instructions..." },
      ];
    default:
      return [
        { key: "category", label: "Category", type: "text", placeholder: "e.g. Insurance, Membership, Legal, Medical..." },
        { key: "details", label: "Details", type: "textarea", placeholder: "Enter any information you want to pass on..." },
      ];
  }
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
export function getEntryFields(type: EntryType, data: Record<string, string>): EntryField[] {
  const fields: EntryField[] = getFieldsForType(type).map((f) => ({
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
