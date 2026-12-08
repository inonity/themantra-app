import { v } from "convex/values";
import { internalMutation, mutation, query, QueryCtx, MutationCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { requireAuth } from "./helpers/auth";

// WhatsApp templates for sending a sale to a customer.
// - Each template is for one situation (to pay / paid / reminder) in one
//   language. The send dialog picks the situation from the sale.
// - HQ templates (`shared`): one list for everyone. Admins add, edit, copy and
//   delete them; anything an admin makes is HQ's.
// - A seller's own: only they see and change them.
// Each user has a language (set by their first send) and may choose which
// template to use per situation and language (users.messageTemplateChoices).
// With no choice, their own template is used before HQ's.

const MAX_OWN = 20;
const MAX_HQ = 30;
const MAX_NAME = 60;
const MAX_BODY = 2000;

const language = v.union(v.literal("en"), v.literal("ms"));
const situation = v.union(v.literal("to_pay"), v.literal("paid"), v.literal("reminder"));

function clean(name: string, body: string) {
  const n = name.trim();
  const b = body.trim();
  if (!n) throw new Error("Give the template a name");
  if (n.length > MAX_NAME) throw new Error(`Name is too long (max ${MAX_NAME} characters)`);
  if (!b) throw new Error("The message can't be empty");
  if (b.length > MAX_BODY) throw new Error(`Message is too long (max ${MAX_BODY} characters)`);
  return { name: n, body: b };
}

function project(t: Doc<"messageTemplates">) {
  return { _id: t._id, name: t.name, language: t.language, situation: t.situation, body: t.body };
}

async function caller(ctx: QueryCtx | MutationCtx) {
  const userId = await requireAuth(ctx);
  const user = await ctx.db.get(userId);
  if (!user) throw new Error("User not found");
  return { userId, user, isAdmin: user.role === "admin" };
}

// Oldest first, so the list keeps the order templates were made in.
async function hqTemplates(ctx: QueryCtx | MutationCtx) {
  return await ctx.db
    .query("messageTemplates")
    .withIndex("by_shared", (q) => q.eq("shared", true))
    .take(MAX_HQ);
}

async function ownTemplates(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const all = await ctx.db
    .query("messageTemplates")
    .withIndex("by_ownerId", (q) => q.eq("ownerId", userId))
    .take(MAX_OWN + MAX_HQ);
  return all.filter((t) => !t.shared);
}

export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const { userId, user, isAdmin } = await caller(ctx);
    return {
      hq: (await hqTemplates(ctx)).map(project),
      mine: isAdmin ? [] : (await ownTemplates(ctx, userId)).map(project),
      choices: user.messageTemplateChoices ?? [],
      language: user.messageLanguage ?? null,
      isAdmin,
    };
  },
});

// Admins add to HQ's list; everyone else adds to their own.
export const create = mutation({
  args: { name: v.string(), language, situation, body: v.string() },
  handler: async (ctx, args) => {
    const { userId, isAdmin } = await caller(ctx);
    if (isAdmin && (await hqTemplates(ctx)).length >= MAX_HQ) {
      throw new Error(`HQ can keep up to ${MAX_HQ} templates`);
    }
    if (!isAdmin && (await ownTemplates(ctx, userId)).length >= MAX_OWN) {
      throw new Error(`You can keep up to ${MAX_OWN} templates`);
    }
    const { name, body } = clean(args.name, args.body);
    return await ctx.db.insert("messageTemplates", {
      ownerId: userId,
      name,
      language: args.language,
      situation: args.situation,
      body,
      shared: isAdmin || undefined,
      updatedAt: Date.now(),
    });
  },
});

// HQ templates are every admin's to change; your own are yours.
async function getEditable(
  ctx: MutationCtx,
  who: { userId: Id<"users">; isAdmin: boolean },
  id: Id<"messageTemplates">
) {
  const template = await ctx.db.get(id);
  if (!template) throw new Error("Template not found");
  const allowed = template.shared ? who.isAdmin : template.ownerId === who.userId;
  if (!allowed) throw new Error("You can't change this template");
  return template;
}

export const update = mutation({
  args: { id: v.id("messageTemplates"), name: v.string(), body: v.string() },
  handler: async (ctx, args) => {
    const who = await caller(ctx);
    await getEditable(ctx, who, args.id);
    const { name, body } = clean(args.name, args.body);
    await ctx.db.patch(args.id, { name, body, updatedAt: Date.now() });
  },
});

export const remove = mutation({
  args: { id: v.id("messageTemplates") },
  handler: async (ctx, args) => {
    const who = await caller(ctx);
    await getEditable(ctx, who, args.id);
    await ctx.db.delete(args.id);
    // Anyone else who chose it falls back to the next one; the send dialog
    // ignores choices that no longer exist.
    const choices = who.user.messageTemplateChoices ?? [];
    if (choices.includes(args.id)) {
      await ctx.db.patch(who.userId, {
        messageTemplateChoices: choices.filter((id) => id !== args.id),
      });
    }
  },
});

// Use this template for its situation and language, in place of any other.
export const use = mutation({
  args: { id: v.id("messageTemplates") },
  handler: async (ctx, args) => {
    const { userId, user } = await caller(ctx);
    const template = await ctx.db.get(args.id);
    if (!template || (!template.shared && template.ownerId !== userId)) {
      throw new Error("Template not found");
    }
    const kept: Id<"messageTemplates">[] = [];
    for (const id of user.messageTemplateChoices ?? []) {
      const other = await ctx.db.get(id);
      if (!other || id === args.id) continue;
      if (other.situation === template.situation && other.language === template.language) continue;
      kept.push(id);
    }
    await ctx.db.patch(userId, { messageTemplateChoices: [...kept, args.id] });
  },
});

export const setLanguage = mutation({
  args: { language },
  handler: async (ctx, args) => {
    const { userId } = await caller(ctx);
    await ctx.db.patch(userId, { messageLanguage: args.language });
  },
});

// The six templates HQ starts with. Run once per deployment:
//   npx convex run messageTemplates:seedStarters          (dev)
//   npx convex run messageTemplates:seedStarters --prod   (production)
// Does nothing if HQ already has templates.
const STARTERS: {
  name: string;
  language: "en" | "ms";
  situation: "to_pay" | "paid" | "reminder";
  lines: string[];
}[] = [
  {
    name: "English",
    language: "en",
    situation: "to_pay",
    lines: [
      "Hi {customer}, thanks for your order with The Mantra!",
      "",
      "{items}",
      "{offer}",
      "",
      "*Total: {total}*",
      "{status}",
      "",
      "{payment}",
    ],
  },
  {
    name: "Malay",
    language: "ms",
    situation: "to_pay",
    lines: [
      "Hi {customer}, terima kasih order dengan The Mantra!",
      "",
      "{items}",
      "{offer}",
      "",
      "*Total: {total}*",
      "{status}",
      "",
      "{payment}",
    ],
  },
  {
    name: "English",
    language: "en",
    situation: "paid",
    lines: [
      "Hi {customer}, payment received. Thank you!",
      "",
      "{items}",
      "*Total: {total}* — {status}",
      "",
      "Hope you love it!",
    ],
  },
  {
    name: "Malay",
    language: "ms",
    situation: "paid",
    lines: [
      "Hi {customer}, payment dah terima. Terima kasih!",
      "",
      "{items}",
      "*Total: {total}* — {status}",
      "",
      "Semoga suka dengan perfume ni!",
    ],
  },
  {
    name: "English",
    language: "en",
    situation: "reminder",
    lines: [
      "Hi {customer}, just a friendly reminder about your order on {date}.",
      "",
      "{items}",
      "*Balance: {balance}*",
      "",
      "{payment}",
    ],
  },
  {
    name: "Malay",
    language: "ms",
    situation: "reminder",
    lines: [
      "Hi {customer}, nak remind sikit pasal order {date} hari tu ya.",
      "",
      "{items}",
      "*Baki: {balance}*",
      "",
      "{payment}",
    ],
  },
];

export const seedStarters = internalMutation({
  args: {},
  handler: async (ctx) => {
    if ((await hqTemplates(ctx)).length > 0) return "HQ already has templates; nothing added";
    const admin = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "admin"))
      .first();
    if (!admin) throw new Error("No admin user to own HQ's templates");
    for (const t of STARTERS) {
      await ctx.db.insert("messageTemplates", {
        ownerId: admin._id,
        name: t.name,
        language: t.language,
        situation: t.situation,
        body: t.lines.join("\n"),
        shared: true,
        updatedAt: Date.now(),
      });
    }
    return `Added ${STARTERS.length} templates`;
  },
});
