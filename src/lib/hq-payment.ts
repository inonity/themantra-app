// How customers pay HQ directly. Shown in the sale form, the record-payment
// dialog and the WhatsApp message sent to customers, so keep them in one place.

export const HQ_BANK = {
  accountHolder: "Inonity Sdn Bhd",
  bankName: "RHB Bank",
  accountNumber: "2660 1600 025125",
} as const;

// HQ's payment QR, served from the app's own domain.
export const HQ_QR_SRC = "/qr-payment.png";

// Reference customers put on a bank transfer to HQ: TM-BT-YYMMDD-<last 4 of phone>.
export function bankTransferReference(date: Date | number, phone?: string): string {
  const d = new Date(date);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yy = String(d.getFullYear()).slice(-2);
  const last4 = (phone ?? "").replace(/\D/g, "").slice(-4) || "XXXX";
  return `TM-BT-${yy}${mm}${dd}-${last4}`;
}
