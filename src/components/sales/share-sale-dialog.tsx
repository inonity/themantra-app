"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CopyIcon, MessageCircleIcon, QrCodeIcon } from "lucide-react";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/useStoreUserEffect";
import { HQ_QR_SRC } from "@/lib/hq-payment";
import Link from "next/link";
import {
  SharePaymentOption,
  FALLBACK_TEMPLATE,
  SITUATIONS,
  pickTemplate,
  saleSituation,
  templateList,
  renderTemplate,
  saleCollector,
  toWhatsAppNumber,
  whatsAppUrl,
} from "@/lib/sale-message";

const PAYMENT_LABELS: Record<SharePaymentOption, string> = {
  none: "None",
  qr: "QR",
  bank_transfer: "Bank transfer",
};

// Chrome only puts PNGs on the clipboard, and seller QRs may be JPEGs.
async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not convert QR"))), "image/png")
  );
}

// Send a sale's summary to the customer on WhatsApp, with how to pay: the
// seller's QR when the seller collects, HQ's QR or bank account when HQ does.
export function ShareSaleDialog({
  sale,
  open,
  onOpenChange,
}: {
  sale: Doc<"sales">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const currentUser = useCurrentUser();
  const collector = saleCollector(sale);
  const hqCollects = collector === "hq";

  // The seller's own QR. Only admins and the seller can read a profile.
  const canReadSellerProfile =
    !!currentUser &&
    !!sale.sellerId &&
    (currentUser.role === "admin" || currentUser._id === sale.sellerId);
  const sellerProfile = useQuery(
    api.agentProfiles.getByAgentId,
    canReadSellerProfile && sale.sellerId ? { agentId: sale.sellerId } : "skip"
  );

  const qrSrc = hqCollects ? HQ_QR_SRC : sellerProfile?.paymentQrUrl ?? null;
  const isPaid = sale.paymentStatus === "paid";

  // Same rules as taking payment: sellers collect by cash or QR, HQ also by bank transfer.
  const options: SharePaymentOption[] = hqCollects
    ? ["none", "qr", "bank_transfer"]
    : ["none", "qr"];

  // Default to how the customer was set to pay, then the seller's preference,
  // then QR if there is one.
  const defaultPayment = useMemo<SharePaymentOption>(() => {
    if (isPaid) return "none";
    const usable = (m?: string): m is SharePaymentOption =>
      (m === "qr" && !!qrSrc) || (m === "bank_transfer" && hqCollects);
    if (usable(sale.paymentMethod)) return sale.paymentMethod;
    if (usable(sellerProfile?.preferredPaymentMethod)) return sellerProfile.preferredPaymentMethod;
    return qrSrc ? "qr" : "none";
  }, [isPaid, qrSrc, hqCollects, sale.paymentMethod, sellerProfile?.preferredPaymentMethod]);

  // Templates: HQ's, then the seller's own. Start on the one for the sale's
  // situation (to pay / paid / reminder) in the seller's language.
  const templateData = useQuery(api.messageTemplates.listMine);
  const setLanguage = useMutation(api.messageTemplates.setLanguage);
  const templates = useMemo(() => {
    const list = templateList(templateData);
    return list.length > 0 ? list : [FALLBACK_TEMPLATE];
  }, [templateData]);
  const [templateChoice, setTemplateChoice] = useState<string | null>(null);
  const situation = saleSituation(sale);
  const template =
    templates.find((t) => t.key === templateChoice) ??
    pickTemplate(templates, situation, templateData?.language ?? "en", templateData?.choices ?? []) ??
    FALLBACK_TEMPLATE;
  const situationLabel = SITUATIONS.find((x) => x.key === template.situation)?.label;

  // The language of the first message a seller sends becomes theirs.
  function rememberLanguage() {
    if (!templateData || templateData.language || template.key === FALLBACK_TEMPLATE.key) return;
    setLanguage({ language: template.language }).catch(() => {});
  }

  const sellerName = useQuery(
    api.users.getDisplayNameById,
    canReadSellerProfile && sale.sellerId ? { userId: sale.sellerId } : "skip"
  );

  const [paymentChoice, setPaymentChoice] = useState<SharePaymentOption | null>(null);
  const payment = paymentChoice ?? defaultPayment;
  const sendsQr = !isPaid && payment === "qr" && !!qrSrc;

  // The seller may edit the text; picking another template or payment option rewrites it.
  const [editedMessage, setEditedMessage] = useState<string | null>(null);
  const message =
    editedMessage ?? renderTemplate(template, sale, payment, sellerName ?? undefined);

  // Fetch the QR up front: iOS only lets a tap open the share sheet straight
  // away, not after waiting on a download.
  const [qrBlob, setQrBlob] = useState<Blob | null>(null);
  useEffect(() => {
    if (!open || !sendsQr || !qrSrc) return;
    let cancelled = false;
    fetch(qrSrc)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => {
        if (!cancelled) setQrBlob(b);
      })
      .catch(() => {
        if (!cancelled) setQrBlob(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, sendsQr, qrSrc]);

  const phone = sale.customerDetail?.phone;
  const hasNumber = !!toWhatsAppNumber(phone);
  const customerName = sale.customerDetail?.name || "the customer";

  async function handleSendQr() {
    if (!qrSrc) return;
    if (!qrBlob) {
      // Could not download it here; let the seller save or share it themselves.
      window.open(qrSrc, "_blank", "noopener,noreferrer");
      return;
    }

    // Phones: the share sheet, where WhatsApp is one tap away.
    const ext = qrBlob.type === "image/jpeg" ? "jpg" : qrBlob.type.split("/")[1] || "png";
    const file = new File([qrBlob], `payment-qr.${ext}`, { type: qrBlob.type || "image/png" });
    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    if (isTouch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch (e) {
        if ((e as Error).name !== "AbortError") toast.error("Could not open sharing");
      }
      return;
    }

    // Computers: copy it, to paste into WhatsApp Web or the desktop app.
    if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": toPng(qrBlob) })]);
        toast.success("QR copied", { description: "Paste it into the WhatsApp chat." });
        return;
      } catch {
        // Fall through to a download.
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("QR downloaded", { description: "Attach it in the WhatsApp chat." });
  }

  async function handleCopyText() {
    try {
      await navigator.clipboard.writeText(message);
      toast.success("Message copied");
    } catch {
      toast.error("Could not copy");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Send to customer</DialogTitle>
          <DialogDescription>
            {hasNumber
              ? `Opens a WhatsApp chat with ${customerName} (${phone}).`
              : "No phone number on this sale. You'll pick the chat in WhatsApp."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="space-y-1.5">
              <Label>Template</Label>
              <Select
                value={template.key}
                onValueChange={(v) => {
                  if (!v) return;
                  setTemplateChoice(v as string);
                  setEditedMessage(null);
                }}
              >
                <SelectTrigger className="w-52">
                  <SelectValue>
                    {situationLabel ? `${situationLabel} — ${template.name}` : template.name}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {SITUATIONS.map((x) => {
                    const list = templates.filter((t) => t.situation === x.key);
                    if (list.length === 0) return null;
                    return (
                      <SelectGroup key={x.key}>
                        <SelectLabel>{x.label}</SelectLabel>
                        {list.map((t) => (
                          <SelectItem key={t.key} value={t.key}>
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
            {/* A paid sale's message is a receipt; there is nothing to pay. */}
            {!isPaid && (
              <div className="space-y-1.5">
                <Label>Payment details</Label>
                <Select
                  value={payment}
                  onValueChange={(v) => {
                    if (!v) return;
                    setPaymentChoice(v as SharePaymentOption);
                    setEditedMessage(null);
                  }}
                >
                  <SelectTrigger className="w-48">
                    <SelectValue>{PAYMENT_LABELS[payment]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((o) => (
                      <SelectItem key={o} value={o} disabled={o === "qr" && !qrSrc}>
                        {PAYMENT_LABELS[o]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!hqCollects && !qrSrc && canReadSellerProfile && sellerProfile !== undefined && (
                  <p className="text-xs text-muted-foreground">
                    {currentUser?._id === sale.sellerId
                      ? "Upload your QR in Settings → Payment Preferences to send it here."
                      : "The seller hasn't uploaded a payment QR."}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="share-message">Message</Label>
              <Link
                href="/dashboard/settings#message-templates"
                className="text-xs text-muted-foreground underline-offset-4 hover:underline"
              >
                Edit templates
              </Link>
            </div>
            <Textarea
              id="share-message"
              value={message}
              onChange={(e) => setEditedMessage(e.target.value)}
              className="max-h-72 font-mono text-xs md:text-xs"
            />
          </div>

          {sendsQr && (
            <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrSrc!}
                alt="Payment QR"
                className="size-16 shrink-0 rounded border bg-white object-contain"
              />
              <p className="text-xs text-muted-foreground">
                WhatsApp links can&apos;t carry images. Send the message first, then tap{" "}
                <span className="font-medium text-foreground">QR</span> to send the code into
                the same chat.
              </p>
            </div>
          )}
        </div>

        <DialogFooter className="flex-row items-center gap-2 sm:justify-end">
          <Button type="button" variant="ghost" size="icon" onClick={handleCopyText}>
            <CopyIcon />
            <span className="sr-only">Copy message</span>
          </Button>
          {sendsQr && (
            <Button type="button" variant="outline" className="flex-1 sm:flex-none" onClick={handleSendQr}>
              <QrCodeIcon />
              QR
            </Button>
          )}
          <Button
            className="flex-1 sm:flex-none"
            nativeButton={false}
            render={
              <a
                href={whatsAppUrl(phone, message)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={rememberLanguage}
              />
            }
          >
            <MessageCircleIcon />
            WhatsApp
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// For when only the id is at hand, e.g. right after recording the sale.
export function ShareSaleByIdDialog({
  saleId,
  open,
  onOpenChange,
}: {
  saleId: Id<"sales">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const data = useQuery(api.sales.getWithLineItems, { saleId });
  if (!data) return null;
  return <ShareSaleDialog sale={data.sale} open={open} onOpenChange={onOpenChange} />;
}
