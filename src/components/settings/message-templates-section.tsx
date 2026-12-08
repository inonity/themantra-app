"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Doc, Id } from "../../../convex/_generated/dataModel";
import { toast } from "sonner";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from "lucide-react";
import { getErrorMessage } from "@/lib/utils";
import {
  FALLBACK_TEMPLATE,
  LANGUAGE_LABELS,
  MessageTemplate,
  PLACEHOLDERS,
  SITUATIONS,
  TemplateLanguage,
  TemplateSituation,
  pickTemplate,
  renderTemplate,
  templateList,
} from "@/lib/sale-message";

// Made-up sales for previews: part paid, and paid in full.
const SAMPLE_SALE = {
  saleDate: Date.now(),
  totalAmount: 300,
  amountPaid: 100,
  paymentStatus: "partial",
  sellerType: "agent",
  customerDetail: { name: "Aisyah", phone: "+60123456789" },
  offerSnapshot: { name: "Any 3 for RM300", minQuantity: 3, bundlePrice: 300 },
  lineItems: [
    { productName: "Mon Amour", variantName: "50ml", quantity: 2, unitPrice: 120, inBundle: true },
    { productName: "Oud Royale", variantName: "50ml", quantity: 1, unitPrice: 120, inBundle: true },
  ],
} as unknown as Doc<"sales">;
const SAMPLE_PAID = {
  ...SAMPLE_SALE,
  amountPaid: 300,
  paymentStatus: "paid",
  paymentMethod: "qr",
} as unknown as Doc<"sales">;

function preview(t: Pick<MessageTemplate, "body" | "language" | "situation">) {
  const sale = t.situation === "paid" ? SAMPLE_PAID : SAMPLE_SALE;
  return renderTemplate(t, sale, "qr", "You");
}

type Draft = {
  id: Id<"messageTemplates"> | null; // the template being edited; null = new
  name: string;
  language: TemplateLanguage;
  situation: TemplateSituation;
  body: string;
};

// Settings → WhatsApp messages. The send dialog picks a template by the sale's
// situation, in the user's language. Admins manage HQ's templates, which
// everyone can use; everyone else can also keep their own.
export function MessageTemplatesSection() {
  const data = useQuery(api.messageTemplates.listMine);
  const create = useMutation(api.messageTemplates.create);
  const update = useMutation(api.messageTemplates.update);
  const remove = useMutation(api.messageTemplates.remove);
  const chooseTemplate = useMutation(api.messageTemplates.use);
  const setLanguage = useMutation(api.messageTemplates.setLanguage);

  const [draft, setDraft] = useState<Draft | null>(null);
  // The template opened in the list, to read it.
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const newEditorRef = useRef<HTMLDivElement>(null);

  const isAdmin = !!data?.isAdmin;
  const language: TemplateLanguage = data?.language ?? "en";
  const templates = templateList(data);
  const choices = data?.choices ?? [];

  // Admins change HQ's templates; everyone changes their own.
  const canChange = (t: MessageTemplate) => (t.own ? true : isAdmin);

  async function handleLanguage(value: TemplateLanguage) {
    setDraft(null);
    try {
      await setLanguage({ language: value });
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not change language"));
    }
  }

  async function handleUse(t: MessageTemplate) {
    try {
      await chooseTemplate({ id: t.key as Id<"messageTemplates"> });
      toast.success("Template in use");
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not change it"));
    }
  }

  async function handleDelete(t: MessageTemplate) {
    const forEveryone = t.own ? "" : " It goes for everyone.";
    if (!confirm(`Delete "${t.name}"?${forEveryone}`)) return;
    try {
      await remove({ id: t.key as Id<"messageTemplates"> });
      if (draft?.id === t.key) setDraft(null);
      toast.success("Template deleted");
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not delete"));
    }
  }

  // A new template for a situation, in the current language: a copy of one,
  // or starting from the one in use.
  function startNew(situation: TemplateSituation, from?: MessageTemplate) {
    const base = from ?? pickTemplate(templates, situation, language, choices);
    const sameKind = base && base.situation === situation && base.language === language;
    setDraft({
      id: null,
      name: from ? `${from.name} (copy)` : "",
      language,
      situation,
      body: sameKind ? base.body : FALLBACK_TEMPLATE.body,
    });
    requestAnimationFrame(() =>
      newEditorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
    );
  }

  function startEdit(t: MessageTemplate) {
    setOpenKey(t.key);
    setDraft({
      id: t.key as Id<"messageTemplates">,
      name: t.name,
      language: t.language,
      situation: t.situation,
      body: t.body,
    });
  }

  async function handleSave() {
    if (!draft) return;
    setSaving(true);
    try {
      if (draft.id) await update({ id: draft.id, name: draft.name, body: draft.body });
      else
        await create({
          name: draft.name,
          language: draft.language,
          situation: draft.situation,
          body: draft.body,
        });
      toast.success("Template saved");
      setDraft(null);
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not save"));
    } finally {
      setSaving(false);
    }
  }

  // Put a placeholder where the cursor is.
  function insertPlaceholder(token: string) {
    if (!draft) return;
    const el = bodyRef.current;
    const start = el?.selectionStart ?? draft.body.length;
    const end = el?.selectionEnd ?? draft.body.length;
    setDraft({ ...draft, body: draft.body.slice(0, start) + token + draft.body.slice(end) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function editor() {
    if (!draft) return null;
    const situationLabel = SITUATIONS.find((x) => x.key === draft.situation)?.label;
    return (
      <div className="space-y-4 rounded-lg border bg-muted/30 p-4">
        <p className="text-xs text-muted-foreground">
          {situationLabel} · {LANGUAGE_LABELS[draft.language]}
          {isAdmin && " · HQ template: everyone can use it"}
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="template-name">Name</Label>
          <Input
            id="template-name"
            value={draft.name}
            maxLength={60}
            placeholder="e.g. With thanks"
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="template-body">Message</Label>
          <Textarea
            id="template-body"
            ref={bodyRef}
            value={draft.body}
            maxLength={2000}
            onChange={(e) => setDraft({ ...draft, body: e.target.value })}
            className="max-h-80 font-mono text-xs md:text-xs"
          />
          <div className="flex flex-wrap gap-1.5">
            {PLACEHOLDERS.map((p) => (
              <button
                key={p.token}
                type="button"
                title={p.help}
                onClick={() => insertPlaceholder(p.token)}
                className="rounded-md border bg-background px-1.5 py-0.5 font-mono text-xs hover:bg-muted"
              >
                {p.token}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Tap a placeholder to add it. Lines with only empty placeholders are left out. *Bold*
            works in WhatsApp.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label>Preview</Label>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border bg-background p-3 font-mono text-xs">
            {preview(draft)}
          </pre>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDraft(null)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    );
  }

  // One template: tap to read it, with what you can do to it.
  function row(t: MessageTemplate, inUse: boolean) {
    const isOpen = openKey === t.key;
    const isEditing = draft?.id === t.key;
    return (
      <div key={t.key} className="py-1">
        <button
          type="button"
          onClick={() => setOpenKey(isOpen ? null : t.key)}
          className="flex w-full items-center gap-2 rounded-md py-1.5 text-left hover:bg-muted/50"
        >
          <ChevronRightIcon
            className={`size-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "rotate-90" : ""}`}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{t.name}</p>
            {!isAdmin && (
              <p className="text-xs text-muted-foreground">{t.own ? "Yours" : "HQ"}</p>
            )}
          </div>
          {inUse && <Badge variant="secondary">In use</Badge>}
        </button>

        {isOpen && !isEditing && (
          <div className="space-y-3 pb-3 pl-6">
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 font-mono text-xs">
              {preview(t)}
            </pre>
            <p className="text-xs text-muted-foreground">Shown with a sample sale.</p>
            <div className="flex flex-wrap gap-2">
              {!inUse && (
                <Button size="sm" variant="outline" onClick={() => handleUse(t)}>
                  <CheckIcon />
                  Use
                </Button>
              )}
              {canChange(t) && (
                <Button size="sm" variant="outline" onClick={() => startEdit(t)}>
                  <PencilIcon />
                  Edit
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => startNew(t.situation, t)}>
                <CopyIcon />
                Copy
              </Button>
              {canChange(t) && (
                <Button size="sm" variant="outline" onClick={() => handleDelete(t)}>
                  <TrashIcon />
                  Delete
                </Button>
              )}
            </div>
          </div>
        )}

        {isEditing && <div className="pb-3">{editor()}</div>}
      </div>
    );
  }

  return (
    <Card id="message-templates" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>WhatsApp messages</CardTitle>
        <CardDescription>
          {isAdmin
            ? "HQ's templates, for everyone. When sending, the app picks one by the sale: to pay, paid or reminder. Sellers can also write their own."
            : "When you send a sale, the app picks the message by the sale: to pay, paid or reminder. Use HQ's templates or write your own."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-1.5">
          <Label>Language</Label>
          <Select
            value={language}
            onValueChange={(v) => v && handleLanguage(v as TemplateLanguage)}
          >
            <SelectTrigger className="w-36">
              <SelectValue>{LANGUAGE_LABELS[language]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="en">English</SelectItem>
              <SelectItem value="ms">Malay</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {data && !data.language
              ? "Not set yet: your first message sets it. Templates below are in this language."
              : "Messages start in this language. Templates below are in it."}
          </p>
        </div>

        {SITUATIONS.map((x) => {
          const list = templates.filter(
            (t) => t.situation === x.key && t.language === language
          );
          const inUse = pickTemplate(list, x.key, language, choices);
          const addingHere = draft && !draft.id && draft.situation === x.key;
          return (
            <div key={x.key} className="space-y-2">
              <div>
                <p className="text-sm font-medium">{x.label}</p>
                <p className="text-xs text-muted-foreground">{x.help}</p>
              </div>
              {list.length > 0 ? (
                <div className="divide-y rounded-lg border px-3">
                  {list.map((t) => row(t, t.key === inUse?.key))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  None in {LANGUAGE_LABELS[language]} yet.
                </p>
              )}
              {addingHere ? (
                <div ref={newEditorRef}>{editor()}</div>
              ) : (
                <Button size="sm" variant="outline" onClick={() => startNew(x.key)}>
                  <PlusIcon />
                  New
                </Button>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
