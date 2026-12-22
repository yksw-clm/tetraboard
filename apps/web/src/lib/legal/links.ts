import { contactTitle, privacy, terms } from "./documents.ts";

export const legalLinks = [
  { href: terms.path, label: terms.title },
  { href: privacy.path, label: privacy.title },
  { href: "/contact", label: contactTitle },
] as const;

export const copyright = "© 2026 TetraBoard";
