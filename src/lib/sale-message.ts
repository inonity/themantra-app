import { format, startOfDay } from "date-fns";
import { ms } from "date-fns/locale";
import type { Doc } from "../../convex/_generated/dataModel";
import { HQ_BANK, bankTransferReference } from "@/lib/hq-payment";

// What to tell the customer about paying, in the WhatsApp message.
export type SharePaymentOption = "none" | "qr" | "bank_transfer";
export type TemplateLanguage = "en" | "ms";

// When a message is sent: money left to pay (the day of the sale), paid in
// full, or a reminder about money still owed (any later day).
export type TemplateSituation = "to_pay" | "paid" | "reminder";

export const SITUATIONS: { key: TemplateSituation; label: string; help: string }[] = [
  { key: "to_pay", label: "To pay", help: "Money left to pay, on the day of the sale." },
  { key: "paid", label: "Paid", help: "Paid in full." },
  { key: "reminder", label: "Reminder", help: "Money still owed, after the day of the sale." },
];

// A message template: HQ's (for everyone) or the user's own. `key` is its id.
export type MessageTemplate = {
  key: string;
  name: string;
  language: TemplateLanguage;
  situation: TemplateSituation;
  body: string;
  own: boolean;
};

type StoredTemplate = {
  _id: string;
  name: string;
  language: TemplateLanguage;
  situation: TemplateSituation;
  body: string;
};

// What a user can send with: HQ's templates, then their own.
export function templateList(data?: { hq: StoredTemplate[]; mine: StoredTemplate[] }) {
  const toTemplate = (own: boolean) => (t: StoredTemplate): MessageTemplate => ({
    key: t._id,
    name: t.name,
    language: t.language,
    situation: t.situation,
    body: t.body,
    own,
  });
  return [...(data?.hq ?? []).map(toTemplate(false)), ...(data?.mine ?? []).map(toTemplate(true))];
}

// Which situation a sale is in today.
export function saleSituation(sale: Doc<"sales">, now = Date.now()): TemplateSituation {
  if (sale.paymentStatus === "paid" || saleBalance(sale) <= 0) return "paid";
  return startOfDay(sale.saleDate) < startOfDay(now) ? "reminder" : "to_pay";
}

// The template the app starts on: for the situation, in the user's language,
// the one they chose to use, else their own, else HQ's.
export function pickTemplate(
  templates: MessageTemplate[],
  situation: TemplateSituation,
  language: TemplateLanguage,
  choices: string[]
): MessageTemplate | undefined {
  const forSituation = templates.filter((t) => t.situation === situation);
  const inLanguage = forSituation.filter((t) => t.language === language);
  return (
    inLanguage.find((t) => choices.includes(t.key)) ??
    inLanguage.find((t) => t.own) ??
    inLanguage[0] ??
    forSituation[0] ??
    templates[0]
  );
}

// Used only if there are no templates at all (HQ's not set up yet), and as the
// starting text for a new one when there's nothing to copy.
export const FALLBACK_TEMPLATE: MessageTemplate = {
  key: "fallback",
  name: "English",
  language: "en",
  situation: "to_pay",
  own: false,
  body: [
    "Hi {customer}, thanks for your order with The Mantra!",
    "",
    "{items}",
    "{offer}",
    "",
    "*Total: {total}*",
    "{status}",
    "",
    "{payment}",
  ].join("\n"),
};

export const LANGUAGE_LABELS: Record<TemplateLanguage, string> = {
  en: "English",
  ms: "Malay",
};

// Placeholders a template can use. {status} and {payment} are written in the
// template's language.
export const PLACEHOLDERS: { token: string; help: string }[] = [
  { token: "{customer}", help: "Customer's name" },
  { token: "{date}", help: "Sale date" },
  { token: "{items}", help: "One line per item" },
  { token: "{offer}", help: "Offer name, if any" },
  { token: "{total}", help: "Total, e.g. RM300.00" },
  { token: "{paid}", help: "Amount paid so far" },
  { token: "{balance}", help: "Amount left to pay" },
  { token: "{status}", help: "Paid in full, or paid and left to pay" },
  { token: "{payment}", help: "How to pay: QR note or bank details" },
  { token: "{seller}", help: "Your name" },
];

const TEXT = {
  en: {
    item: "Item",
    offer: "Offer",
    paidInFull: "Paid in full",
    paid: "Paid",
    toPay: "Balance",
    there: "there",
    methods: { cash: "cash", qr: "QR", bank_transfer: "bank transfer", online: "online", other: "other" },
    qr: (amount: string) => `Scan the QR below to pay ${amount}, then send me the receipt. Thanks!`,
    bankTitle: "Bank transfer",
    reference: "Ref",
    receipt: "Please send me the receipt once you've transferred.",
  },
  ms: {
    item: "Item",
    offer: "Promo",
    paidInFull: "Dah bayar penuh",
    paid: "Dah bayar",
    toPay: "Baki",
    there: "",
    methods: { cash: "cash", qr: "QR", bank_transfer: "transfer", online: "online", other: "lain-lain" },
    qr: (amount: string) =>
      `Boleh scan QR ni untuk bayar ${amount} ya. Dah bayar nanti send resit kat saya. Terima kasih!`,
    bankTitle: "Bank transfer",
    reference: "Ref",
    receipt: "Dah transfer nanti send resit kat saya ya.",
  },
} as const;

function rm(n: number): string {
  return `RM${n.toFixed(2)}`;
}

// Who receives the customer's money for this sale. Mirrors the sale form and
// the record-payment dialog: unset means the seller collects, except for HQ's
// own sales (website orders and the like), where there is no agent to pay.
export function saleCollector(sale: Doc<"sales">): "agent" | "hq" {
  if (sale.paymentCollector) return sale.paymentCollector;
  return sale.sellerType === "business" ? "hq" : "agent";
}

export function saleBalance(sale: Doc<"sales">): number {
  return Math.max(0, Math.round((sale.totalAmount - sale.amountPaid) * 100) / 100);
}

// Fill a template in for a sale. Uses WhatsApp's own formatting (*bold*); the
// seller can still edit the result before sending.
export function renderTemplate(
  template: Pick<MessageTemplate, "body" | "language">,
  sale: Doc<"sales">,
  payment: SharePaymentOption,
  sellerName?: string
): string {
  const t = TEXT[template.language];
  const isPaid = sale.paymentStatus === "paid";
  const balance = saleBalance(sale);

  const items = (sale.lineItems ?? [])
    .map((item) => {
      const name = [item.productName ?? t.item, item.variantName ? `(${item.variantName})` : ""]
        .filter(Boolean)
        .join(" ");
      // Bundled items are priced by the offer, not one by one.
      const price =
        item.unitPrice != null && !item.inBundle ? ` — ${rm(item.unitPrice * item.quantity)}` : "";
      return `• ${name} × ${item.quantity}${price}`;
    })
    .join("\n");

  let status: string;
  if (isPaid) {
    const method = sale.paymentMethod ? ` (${t.methods[sale.paymentMethod]})` : "";
    status = `${t.paidInFull}${method}`;
  } else {
    // Nothing paid yet: the total already says what to pay.
    status =
      sale.amountPaid > 0 ? `${t.paid}: ${rm(sale.amountPaid)}\n*${t.toPay}: ${rm(balance)}*` : "";
  }

  let paymentText = "";
  if (!isPaid && payment === "qr") paymentText = t.qr(rm(balance));
  if (!isPaid && payment === "bank_transfer") {
    paymentText = [
      `*${t.bankTitle}*`,
      HQ_BANK.accountHolder,
      `${HQ_BANK.bankName} ${HQ_BANK.accountNumber}`,
      `${t.reference}: ${bankTransferReference(sale.saleDate, sale.customerDetail?.phone)}`,
      t.receipt,
    ].join("\n");
  }

  const values: Record<string, string> = {
    customer: sale.customerDetail?.name?.trim() || t.there,
    date: format(sale.saleDate, "d MMM yyyy", template.language === "ms" ? { locale: ms } : undefined),
    items,
    offer: sale.offerSnapshot ? `${t.offer}: ${sale.offerSnapshot.name}` : "",
    total: rm(sale.totalAmount),
    paid: rm(sale.amountPaid),
    balance: rm(balance),
    status,
    payment: paymentText,
    seller: sellerName ?? "",
  };

  const lines = template.body.split("\n").flatMap((line) => {
    const filled = line.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);
    // A line that was only placeholders, all empty, goes rather than leaving a gap.
    const hadPlaceholder = /\{\w+\}/.test(line);
    if (hadPlaceholder && !filled.trim()) return [];
    return [filled];
  });

  return lines
    .join("\n")
    .replace(/[ \t]+([,!?.])/g, "$1") // "Hai , terima" when there is no name
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// A number wa.me accepts: digits only, with the country code. Malaysian
// numbers typed with a leading 0 (or as +60 0…) get it fixed up.
export function toWhatsAppNumber(phone?: string): string | null {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("600")) digits = "60" + digits.slice(3);
  else if (digits.startsWith("0")) digits = "60" + digits.slice(1);
  // A bare country code is not a number.
  return digits.length >= 8 ? digits : null;
}

export function whatsAppUrl(phone: string | undefined, text: string): string {
  const number = toWhatsAppNumber(phone);
  return `https://wa.me/${number ?? ""}?text=${encodeURIComponent(text)}`;
}
