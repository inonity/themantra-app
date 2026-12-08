import { defineSchema, defineTable } from "convex/server";
import { authTables } from "@convex-dev/auth/server";
import { v } from "convex/values";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { users: _users, ...otherAuthTables } = authTables;

export default defineSchema({
  ...otherAuthTables,

  users: defineTable({
    // Auth fields (must keep these)
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    // Custom fields
    role: v.optional(
      v.union(v.literal("admin"), v.literal("agent"), v.literal("sales"))
    ),
    nickname: v.optional(v.string()),
    address: v.optional(v.string()),
    invitedBy: v.optional(v.id("users")),
    // Pending email change
    pendingEmail: v.optional(v.string()),
    pendingEmailToken: v.optional(v.string()),
    pendingEmailExpiresAt: v.optional(v.number()),
    passwordResetToken: v.optional(v.string()),
    passwordResetExpiresAt: v.optional(v.number()),
    updatedAt: v.optional(v.number()),
    // WhatsApp messages to customers: the language this user sends in (set by
    // their first send), and the template they chose to use for each situation
    // in each language (messageTemplates ids, at most one per pair).
    messageLanguage: v.optional(v.union(v.literal("en"), v.literal("ms"))),
    messageTemplateChoices: v.optional(v.array(v.id("messageTemplates"))),
    // NOTE: "distributor" and "stockist" roles planned for future
  })
    .index("email", ["email"])
    .index("phone", ["phone"])
    .index("by_role", ["role"])
    .index("by_passwordResetToken", ["passwordResetToken"]),

  // WhatsApp message templates for sending sales to customers: HQ's (made by
  // admins, for everyone) or a seller's own.
  messageTemplates: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    language: v.union(v.literal("en"), v.literal("ms")),
    // When it is sent: money left to pay (sent the day of the sale), paid in
    // full, or a reminder about money still owed.
    situation: v.union(v.literal("to_pay"), v.literal("paid"), v.literal("reminder")),
    body: v.string(),
    // HQ's: made by an admin, for everyone.
    shared: v.optional(v.boolean()),
    updatedAt: v.number(),
  })
    .index("by_ownerId", ["ownerId"])
    .index("by_shared", ["shared"]),

  products: defineTable({
    name: v.string(),
    shortCode: v.optional(v.string()), // 2-letter code, e.g. "MA" for "Mon Amour"
    description: v.optional(v.string()),
    collection: v.optional(v.string()), // e.g. "Inspired"
    price: v.optional(v.number()), // deprecated — price is now on productVariants
    status: v.union(v.literal("active"), v.literal("discontinued"), v.literal("future_release")),
    updatedAt: v.optional(v.number()),
  })
    .index("by_status", ["status"])
    .index("by_shortCode", ["shortCode"])
    .index("by_collection", ["collection"]),

  productVariants: defineTable({
    productId: v.id("products"),
    name: v.string(),           // auto-generated: "30ML" for customers, "Tester 10ML" for agents
    sizeMl: v.optional(v.number()),
    type: v.optional(v.string()), // agent variant type label e.g. "Tester", "Refill" (agents only)
    price: v.number(),          // retail price for this variant
    forWho: v.optional(v.union(
      v.literal("customers"),   // customer-facing (shown in public/customer flows)
      v.literal("agents"),      // agent-only (tester, refill — hidden from customers)
      v.literal("both")         // visible in all flows
    )),
    // Legacy fields — kept optional for existing documents until migration runs
    variantType: v.optional(v.union(
      v.literal("standard"),
      v.literal("tester"),
      v.literal("filling")
    )),
    agentOnly: v.optional(v.boolean()),
    status: v.union(v.literal("active"), v.literal("discontinued")),
    sortOrder: v.optional(v.number()), // controls display order within a product
    updatedAt: v.optional(v.number()),
  })
    .index("by_productId", ["productId"])
    .index("by_productId_and_status", ["productId", "status"]),

  batches: defineTable({
    productId: v.id("products"),
    variantId: v.optional(v.id("productVariants")), // which variant this batch produces
    batchCode: v.string(),
    manufacturedDate: v.string(), // ISO date string
    expectedReadyDate: v.optional(v.string()), // expected maturation date (ISO date string)
    totalQuantity: v.number(),
    status: v.union(
      v.literal("upcoming"),
      v.literal("partial"),   // some units released, batch still maturing
      v.literal("available"),
      v.literal("depleted"),
      v.literal("cancelled")
    ),
    // How many units have been released to business inventory so far.
    // Only meaningful for partial/available batches; absent = 0 for upcoming.
    releasedQuantity: v.optional(v.number()),
    notes: v.optional(v.string()),
    originSource: v.optional(v.string()), // deprecated, kept optional for existing data
    updatedAt: v.optional(v.number()),
  })
    .index("by_productId", ["productId"])
    .index("by_productId_and_status", ["productId", "status"])
    .index("by_batchCode", ["batchCode"]),

  sales: defineTable({
    // b2c = agent→customer, b2b = HQ→agent/stockist
    type: v.union(v.literal("b2c"), v.literal("b2b")),

    // Parties
    sellerType: v.union(v.literal("business"), v.literal("agent")),
    sellerId: v.optional(v.id("users")),
    buyerType: v.union(v.literal("agent"), v.literal("customer")),
    buyerId: v.optional(v.id("users")),

    // Customer (B2C only)
    customerDetail: v.optional(
      v.object({
        name: v.string(),
        phone: v.optional(v.string()),
        email: v.optional(v.string()),
      })
    ),

    // Sale details
    saleChannel: v.union(
      v.literal("direct"),
      v.literal("agent"),
      v.literal("tiktok"),
      v.literal("shopee"),
      v.literal("website"), // an order placed on the storefront; HQ is the seller
      v.literal("other"),
      v.literal("internal")
    ),
    // Only set when saleChannel === "internal" — why the agent pulled stock out without a customer
    internalReason: v.optional(
      v.union(
        v.literal("damage"),
        v.literal("self_use"),
        v.literal("lost"),
        v.literal("gift_pr"),
        v.literal("gift_giveaway"),
        v.literal("gift_goodwill")
      )
    ),
    offerId: v.optional(v.id("offers")),
    // Snapshot of offer at time of sale (immutable historical record)
    offerSnapshot: v.optional(
      v.object({
        name: v.string(),
        minQuantity: v.number(),
        bundlePrice: v.number(),
        hqBundlePrice: v.optional(v.number()),
      })
    ),
    notes: v.optional(v.string()),

    // Financials
    totalAmount: v.number(),
    totalQuantity: v.number(),

    // Payment
    paymentStatus: v.union(
      v.literal("unpaid"),
      v.literal("paid"),
      v.literal("partial")
    ),
    amountPaid: v.number(),
    paymentMethod: v.optional(
      v.union(
        v.literal("cash"),
        v.literal("qr"),
        v.literal("bank_transfer"),
        v.literal("online"),
        v.literal("other")
      )
    ),
    paymentProofStorageId: v.optional(v.id("_storage")),
    amountReceived: v.optional(v.number()), // what customer actually paid
    overpaymentAmount: v.optional(v.number()), // excess when customer pays more than totalAmount
    overpaymentRecipient: v.optional(v.union(v.literal("seller"), v.literal("hq"))), // who keeps the overpayment
    paidAt: v.optional(v.number()),

    // Stock model & HQ pricing
    stockModel: v.optional(
      v.union(
        v.literal("hold_paid"),
        v.literal("consignment"),
        v.literal("presell"),
        v.literal("dropship") // legacy — kept for existing records
      )
    ),
    hqPrice: v.optional(v.number()),
    agentCommission: v.optional(v.number()),
    hqSettled: v.optional(v.boolean()),
    settlementId: v.optional(v.id("agentSettlements")),
    dropshipCollector: v.optional(
      v.union(v.literal("agent"), v.literal("hq"))
    ),
    paymentCollector: v.optional(
      v.union(v.literal("agent"), v.literal("hq"))
    ),

    // Ecommerce (future)
    externalOrderId: v.optional(v.string()),
    externalPlatform: v.optional(v.string()),

    // Fulfillment tracking
    fulfillmentStatus: v.optional(
      v.union(
        v.literal("fulfilled"),
        v.literal("pending_stock"),
        v.literal("partial")
      )
    ),
    fulfilledAt: v.optional(v.number()),
    interestId: v.optional(v.id("interests")),
    lineItems: v.optional(
      v.array(
        v.object({
          productId: v.id("products"),
          variantId: v.optional(v.id("productVariants")),
          variantName: v.optional(v.string()), // snapshot of variant name at sale time
          quantity: v.number(),
          unitPrice: v.optional(v.number()),
          // Snapshot of product at time of sale (immutable historical record)
          productName: v.optional(v.string()),
          productPrice: v.optional(v.number()), // original retail price at sale time
          fulfillmentSource: v.optional(
            v.union(
              v.literal("agent_stock"),
              v.literal("hq_transfer"),
              v.literal("hq_direct"),
              v.literal("pending_batch"),
              v.literal("future_release")
            )
          ),
          fulfilledQuantity: v.optional(v.number()),
          batchId: v.optional(v.id("batches")),
          fulfilledAt: v.optional(v.number()),
          hqUnitPrice: v.optional(v.number()),
          inBundle: v.optional(v.boolean()),
        })
      )
    ),

    // Metadata
    saleDate: v.number(),
    recordedBy: v.id("users"),
    cancelledAt: v.optional(v.number()),
    cancelledBy: v.optional(v.id("users")),
    cancellationReason: v.optional(v.string()),
  })
    .index("by_sellerId_and_saleDate", ["sellerId", "saleDate"])
    .index("by_paymentStatus_and_saleDate", ["paymentStatus", "saleDate"])
    .index("by_saleChannel_and_saleDate", ["saleChannel", "saleDate"])
    .index("by_type_and_saleDate", ["type", "saleDate"])
    .index("by_saleDate", ["saleDate"])
    .index("by_buyerId_and_saleDate", ["buyerId", "saleDate"])
    .index("by_fulfillmentStatus_and_saleDate", ["fulfillmentStatus", "saleDate"]),

  batchEvents: defineTable({
    batchId: v.id("batches"),
    productId: v.id("products"),
    variantId: v.optional(v.id("productVariants")),
    type: v.union(
      v.literal("released"),
      v.literal("status_changed")
    ),
    quantity: v.optional(v.number()), // for "released"
    previousStatus: v.optional(
      v.union(
        v.literal("upcoming"),
        v.literal("partial"),
        v.literal("available"),
        v.literal("depleted"),
        v.literal("cancelled")
      )
    ),
    newStatus: v.optional(
      v.union(
        v.literal("upcoming"),
        v.literal("partial"),
        v.literal("available"),
        v.literal("depleted"),
        v.literal("cancelled")
      )
    ),
    notes: v.optional(v.string()),
    recordedBy: v.id("users"),
    recordedAt: v.number(),
  })
    .index("by_batchId_and_recordedAt", ["batchId", "recordedAt"])
    .index("by_recordedAt", ["recordedAt"]),

  stockMovements: defineTable({
    batchId: v.id("batches"),
    productId: v.id("products"),
    variantId: v.optional(v.id("productVariants")),
    // "customer" appears only on reversal movements created when a sale is cancelled
    fromPartyType: v.union(
      v.literal("business"),
      v.literal("agent"),
      v.literal("customer")
    ),
    fromPartyId: v.optional(v.id("users")),
    toPartyType: v.union(
      v.literal("business"),
      v.literal("agent"),
      v.literal("customer"),
      v.literal("writeoff")
    ),
    toPartyId: v.optional(v.id("users")),
    quantity: v.number(),
    movedAt: v.number(),
    notes: v.optional(v.string()),
    recordedBy: v.id("users"),
    salePrice: v.optional(v.number()),
    unitPrice: v.optional(v.number()),
    saleId: v.optional(v.id("sales")),
    stockModel: v.optional(
      v.union(
        v.literal("hold_paid"),
        v.literal("consignment"),
        v.literal("presell"),
        v.literal("dropship") // legacy — kept for existing records
      )
    ),
    hqUnitPrice: v.optional(v.number()),
    // Set when toPartyType === "writeoff" — why the stock was written off.
    // gift_* categories are deliberate giveaways (marketing spend), not losses.
    writeOffCategory: v.optional(
      v.union(
        v.literal("damaged"),
        v.literal("expired"),
        v.literal("lost"),
        v.literal("miscount"),
        v.literal("sample"),
        v.literal("self_use"),
        v.literal("gift_pr"),
        v.literal("gift_giveaway"),
        v.literal("gift_goodwill"),
        v.literal("other")
      )
    ),
    // RM value of the written-off stock, recorded regardless of who absorbs the cost.
    // Agent chargeable lines: quantity × HQ price (matches salePrice).
    // HQ write-offs and absorbed lines: quantity × retail price — nobody is billed,
    // but the value is still needed to report gifting/shrinkage as a cost.
    writeOffValue: v.optional(v.number()),
    // Salesperson or user blamed for the loss (HQ-side write-offs only — agent losses already identified via fromPartyId)
    attributedToUserId: v.optional(v.id("users")),
  })
    .index("by_productId", ["productId"])
    .index("by_batchId", ["batchId"])
    .index("by_recordedBy", ["recordedBy"])
    .index("by_toPartyType", ["toPartyType"])
    .index("by_saleId", ["saleId"]),

  inventory: defineTable({
    batchId: v.id("batches"),
    productId: v.id("products"),
    variantId: v.optional(v.id("productVariants")),
    heldByType: v.union(v.literal("business"), v.literal("agent")),
    heldById: v.optional(v.id("users")), // agentId when heldByType is "agent"
    quantity: v.number(),
    stockModel: v.optional(
      v.union(v.literal("hold_paid"), v.literal("consignment"), v.literal("presell"), v.literal("dropship"))
    ),
    updatedAt: v.optional(v.number()),
    // NOTE: "distributor" and "stockist" heldByType values planned for future
  })
    .index("by_productId", ["productId"])
    .index("by_batchId_and_heldByType_and_heldById", [
      "batchId",
      "heldByType",
      "heldById",
    ])
    .index("by_heldByType_and_heldById", ["heldByType", "heldById"])
    .index("by_batchId_and_heldByType_and_heldById_and_stockModel", [
      "batchId",
      "heldByType",
      "heldById",
      "stockModel",
    ]),

  offers: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    type: v.literal("bundle"), // extensible later with v.union(...)
    minQuantity: v.number(), // e.g. 3
    bundlePrice: v.number(), // e.g. 100 (total for the bundle)
    // Product scope — AND with sizeMl/forWho filters below
    productId: v.optional(v.id("products")), // single product mode
    productIds: v.optional(v.array(v.id("products"))), // multiple products mode
    collection: v.optional(v.string()), // collection filter (absent = all collections)
    // Size filter — if set, only applies to variants with this sizeMl
    sizeMl: v.optional(v.number()),
    // Audience filter — if set, only applies in matching sale context
    forWho: v.optional(v.union(
      v.literal("customers"),
      v.literal("agents"),
      v.literal("both")
    )),
    // Legacy variant scope (kept for backward compat with old offers)
    variantId: v.optional(v.id("productVariants")),
    variantIds: v.optional(v.array(v.id("productVariants"))),
    agentIds: v.optional(v.array(v.id("users"))), // eligible agents (empty/absent = all)
    isActive: v.boolean(),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
    createdBy: v.id("users"),
    updatedAt: v.optional(v.number()),
  }).index("by_isActive", ["isActive"]),

  offerPricing: defineTable({
    offerId: v.id("offers"),
    rateId: v.id("rates"),
    rateType: v.union(v.literal("fixed"), v.literal("percentage")),
    rateValue: v.number(),
    updatedBy: v.id("users"),
    updatedAt: v.optional(v.number()),
  })
    .index("by_offerId_and_rateId", ["offerId", "rateId"])
    .index("by_offerId", ["offerId"])
    .index("by_rateId", ["rateId"]),

  rates: defineTable({
    name: v.string(),
    // Per (collection, sizeMl) HQ pricing for customer-facing variants
    collectionRates: v.array(
      v.object({
        collection: v.string(),
        sizeMl: v.optional(v.number()), // optional for backward compat with old documents
        rateType: v.union(v.literal("fixed"), v.literal("percentage")),
        rateValue: v.number(),
      })
    ),
    // Per agent variant type HQ pricing (e.g. Tester, Refill)
    agentVariantRates: v.optional(
      v.array(
        v.object({
          type: v.string(),
          rateType: v.union(v.literal("fixed"), v.literal("percentage")),
          rateValue: v.number(),
        })
      )
    ),
    // Legacy — kept for backward compat, no longer used in pricing logic
    forWhoRates: v.optional(
      v.array(
        v.object({
          forWho: v.union(
            v.literal("customers"),
            v.literal("agents"),
            v.literal("both")
          ),
          rateType: v.union(v.literal("fixed"), v.literal("percentage")),
          rateValue: v.number(),
        })
      )
    ),
    defaultRate: v.optional(
      v.object({
        rateType: v.union(v.literal("fixed"), v.literal("percentage")),
        rateValue: v.number(),
      })
    ),
    createdBy: v.id("users"),
    updatedAt: v.optional(v.number()),
  }).index("by_name", ["name"]),

  agentProfiles: defineTable({
    agentId: v.id("users"),
    rateId: v.optional(v.id("rates")),
    defaultStockModel: v.optional(
      v.union(
        v.literal("hold_paid"),
        v.literal("consignment"),
        v.literal("presell"),
        v.literal("dropship") // legacy — kept for existing records
      )
    ),
    // Default collector when recording a sale (only applies for consignment/presell;
    // hold_paid is always collected by the seller)
    paymentCollectorPreference: v.optional(
      v.union(v.literal("agent"), v.literal("hq"))
    ),
    // Default payment method shown in the sale form. Limited to methods that the
    // visibility rules allow: cash/qr (seller collects) or cash/qr/bank_transfer (HQ collects).
    preferredPaymentMethod: v.optional(
      v.union(
        v.literal("cash"),
        v.literal("qr"),
        v.literal("bank_transfer")
      )
    ),
    // Seller's own QR image — shown when the seller collects via QR
    paymentQrStorageId: v.optional(v.id("_storage")),
    // --- Commission payout details (how HQ pays the seller) ---
    // How the seller prefers to receive their commission from HQ
    payoutMethod: v.optional(
      v.union(v.literal("bank_transfer"), v.literal("qr"))
    ),
    payoutBankName: v.optional(v.string()),
    payoutBankAccountNumber: v.optional(v.string()),
    payoutBankAccountHolder: v.optional(v.string()),
    // Seller's DuitNow/e-wallet QR — shown to HQ when paying commission via QR
    payoutQrStorageId: v.optional(v.id("_storage")),
    notes: v.optional(v.string()),
    updatedAt: v.optional(v.number()),
  }).index("by_agentId", ["agentId"]),

  agentSettlements: defineTable({
    agentId: v.id("users"),
    referenceId: v.string(),
    saleIds: v.array(v.id("sales")),
    totalAmount: v.number(),
    // agent_to_hq = agent owes HQ (agent collected payment)
    // hq_to_agent = HQ owes agent commission (HQ collected payment)
    direction: v.optional(
      v.union(v.literal("agent_to_hq"), v.literal("hq_to_agent"))
    ),
    // pending = accumulating sales, submitted = agent recorded payment, paid = admin confirmed
    paymentStatus: v.union(
      v.literal("pending"),
      v.literal("submitted"),
      v.literal("paid")
    ),
    amountPaid: v.number(),
    paymentMethod: v.optional(
      v.union(
        v.literal("cash"),
        v.literal("bank_transfer"),
        v.literal("qr"),
        v.literal("online"), // legacy — kept for existing records
        v.literal("other")
      )
    ),
    paidAt: v.optional(v.number()), // when admin confirmed
    // Agent payment submission fields
    paymentDate: v.optional(v.number()), // date agent says they transferred
    submittedAt: v.optional(v.number()), // when agent clicked "record payment"
    agentNotes: v.optional(v.string()), // optional note from agent
    confirmedAt: v.optional(v.number()), // when admin confirmed
    notes: v.optional(v.string()), // admin notes
    createdAt: v.number(),
  })
    .index("by_agentId", ["agentId"])
    .index("by_referenceId", ["referenceId"])
    .index("by_agentId_and_paymentStatus", ["agentId", "paymentStatus"])
    .index("by_agentId_and_direction_and_paymentStatus", [
      "agentId",
      "direction",
      "paymentStatus",
    ]),

  agentInvites: defineTable({
    email: v.string(),
    name: v.string(),
    phone: v.string(),
    role: v.optional(v.union(v.literal("agent"), v.literal("sales"))),
    inviteToken: v.string(),
    status: v.union(v.literal("pending"), v.literal("completed")),
    emailStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("failed")
      )
    ),
    emailSentAt: v.optional(v.number()),
    emailError: v.optional(v.string()),
    createdBy: v.id("users"),
    updatedAt: v.optional(v.number()),
  })
    .index("by_inviteToken", ["inviteToken"])
    .index("by_email", ["email"])
    .index("by_status", ["status"]),

  interests: defineTable({
    agentId: v.id("users"),
    customerDetail: v.object({
      name: v.string(),
      phone: v.optional(v.string()),
      email: v.optional(v.string()),
    }),
    items: v.array(
      v.object({
        productId: v.id("products"),
        variantId: v.optional(v.id("productVariants")),
        quantity: v.number(),
      })
    ),
    notes: v.optional(v.string()),
    status: v.union(
      v.literal("active"),
      v.literal("converted"),
      v.literal("cancelled")
    ),
    convertedSaleId: v.optional(v.id("sales")),
    formId: v.optional(v.id("interestForms")),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_agentId_and_status", ["agentId", "status"])
    .index("by_agentId_and_createdAt", ["agentId", "createdAt"])
    .index("by_status", ["status"])
    .index("by_formId_and_status", ["formId", "status"])
    .index("by_formId_and_createdAt", ["formId", "createdAt"]),

  interestForms: defineTable({
    agentId: v.id("users"),
    slug: v.string(),
    title: v.optional(v.string()),
    stockModel: v.union(
      v.literal("hold_paid"),
      v.literal("consignment"),
      v.literal("presell")
    ),
    date: v.string(), // ISO date string shown on the form
    offerId: v.optional(v.id("offers")),
    notes: v.optional(v.string()),
    status: v.union(v.literal("active"), v.literal("closed")),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_slug", ["slug"])
    .index("by_agentId_and_status", ["agentId", "status"])
    .index("by_agentId_and_createdAt", ["agentId", "createdAt"]),

  quickSwitchSessions: defineTable({
    realUserId: v.id("users"), // the admin who initiated the switch
    actingAsUserId: v.id("users"), // the user being impersonated
  }).index("by_realUserId", ["realUserId"]),

  saleCorrections: defineTable({
    saleId: v.id("sales"),
    lineItemIndex: v.number(),
    oldBatchId: v.id("batches"),
    newBatchId: v.id("batches"),
    quantity: v.number(),
    productId: v.id("products"),
    variantId: v.optional(v.id("productVariants")),
    holderType: v.union(v.literal("agent"), v.literal("business")),
    holderId: v.optional(v.id("users")),
    stockModel: v.optional(
      v.union(
        v.literal("hold_paid"),
        v.literal("consignment"),
        v.literal("presell"),
        v.literal("dropship")
      )
    ),
    reason: v.optional(v.string()),
    correctedBy: v.id("users"),
    correctedAt: v.number(),
  })
    .index("by_saleId", ["saleId"])
    .index("by_correctedAt", ["correctedAt"])
    .index("by_oldBatchId", ["oldBatchId"])
    .index("by_newBatchId", ["newBatchId"]),

  stockRequests: defineTable({
    agentId: v.id("users"),
    productId: v.id("products"),
    variantId: v.optional(v.id("productVariants")),
    quantity: v.number(),
    notes: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("fulfilled"),
      v.literal("cancelled")
    ),
    createdAt: v.number(),
    updatedAt: v.optional(v.number()),
  })
    .index("by_agentId_and_status", ["agentId", "status"])
    .index("by_status_and_createdAt", ["status", "createdAt"]),

  /* -------------------------- MCP access -------------------------- */

  // Personal access tokens used by MCP clients (Claude Code, Codex, Claude
  // Desktop) to reach the /mcp endpoint. Only the SHA-256 hash is stored —
  // the secret is shown once at creation and cannot be recovered afterwards.
  mcpTokens: defineTable({
    userId: v.id("users"), // whose data and role this token acts as
    name: v.string(), // human label, e.g. "Huzaifah — MacBook"
    tokenHash: v.string(), // sha256 hex of the full secret
    tokenPrefix: v.string(), // first 6 chars of the secret body, for display
    // manual = created on the settings page, oauth = minted by the claude.ai
    // connector flow.
    source: v.union(v.literal("manual"), v.literal("oauth")),
    oauthClientId: v.optional(v.string()),
    lastUsedAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()), // absent = never expires
    revokedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_userId_and_createdAt", ["userId", "createdAt"]),

  // OAuth clients that registered themselves (RFC 7591). claude.ai registers
  // once, the first time someone adds the connector.
  mcpOAuthClients: defineTable({
    clientId: v.string(),
    clientName: v.optional(v.string()),
    redirectUris: v.array(v.string()),
    createdAt: v.number(),
  }).index("by_clientId", ["clientId"]),

  // Short-lived PKCE authorization codes. Consumed once at the token endpoint
  // and deleted immediately.
  mcpOAuthCodes: defineTable({
    code: v.string(),
    clientId: v.string(),
    userId: v.id("users"),
    redirectUri: v.string(),
    codeChallenge: v.string(),
    expiresAt: v.number(),
  }).index("by_code", ["code"]),

  // One row per MCP tool call, so the team can see how much the connectors are
  // used and which tools actually earn their place. Arguments are deliberately
  // not stored — they can contain customer names and other PII.
  mcpToolCalls: defineTable({
    tokenId: v.id("mcpTokens"),
    userId: v.id("users"),
    tool: v.string(),
    ok: v.boolean(),
    durationMs: v.number(),
    errorMessage: v.optional(v.string()),
    calledAt: v.number(),
  })
    .index("by_calledAt", ["calledAt"])
    .index("by_userId_and_calledAt", ["userId", "calledAt"])
    .index("by_tokenId_and_calledAt", ["tokenId", "calledAt"]),

  // Orders placed by anonymous shoppers on the storefront (../themantra-site).
  // Kept apart from `sales`: a sale needs a seller, a stock model and batches,
  // none of which exist until HQ picks and packs the order. `saleId` links the
  // two once the order has been recorded as a sale.
  orders: defineTable({
    orderNumber: v.string(), // shown to the shopper, e.g. "TM-7K3Q9P"
    // Secret that lets the shopper view the order without an account. Checked
    // by every public function that takes an orderNumber.
    accessKey: v.string(),
    status: v.union(
      v.literal("awaiting_payment"),
      v.literal("paid"),
      v.literal("shipped"),
      v.literal("delivered"),
      v.literal("cancelled"),
      v.literal("expired")
    ),
    customer: v.object({
      name: v.string(),
      email: v.string(),
      phone: v.string(),
    }),
    shippingAddress: v.object({
      line1: v.string(),
      line2: v.optional(v.string()),
      city: v.string(),
      postcode: v.string(),
      state: v.string(),
    }),
    shippingZone: v.union(v.literal("west"), v.literal("east")),
    // Snapshot at order time; bounded by MAX_LINES in helpers/checkout.ts.
    lines: v.array(
      v.object({
        productId: v.id("products"),
        variantId: v.id("productVariants"),
        productName: v.string(),
        variantName: v.string(),
        sizeMl: v.optional(v.number()),
        unitPrice: v.number(),
        quantity: v.number(),
      })
    ),
    // All in RM, rounded to sen. total = subtotal − discount + shippingFee.
    subtotal: v.number(), // before any offer
    // The offer the shopper got, snapshotted (see helpers/checkout.ts).
    discount: v.optional(
      v.object({
        offerId: v.id("offers"),
        name: v.string(),
        minQuantity: v.number(),
        bundlePrice: v.number(),
        amount: v.number(), // RM taken off
      })
    ),
    shippingFee: v.number(),
    total: v.number(),
    notes: v.optional(v.string()),
    expiresAt: v.number(), // unpaid orders lapse after this
    paidAt: v.optional(v.number()),
    shippedAt: v.optional(v.number()),
    courier: v.optional(v.string()),
    trackingNumber: v.optional(v.string()),
    deliveredAt: v.optional(v.number()),
    cancelledAt: v.optional(v.number()),
    cancelledBy: v.optional(v.id("users")),
    cancellationReason: v.optional(v.string()),
    // Set when money arrives for an order that was no longer awaiting it —
    // e.g. paid after an admin cancelled it. Someone has to refund or ship.
    needsAttention: v.optional(v.string()),
    saleId: v.optional(v.id("sales")),
    updatedAt: v.number(),
  })
    .index("by_orderNumber", ["orderNumber"])
    .index("by_status_and_expiresAt", ["status", "expiresAt"])
    .index("by_needsAttention", ["needsAttention"]),

  // One row per attempt to pay an order. A shopper may retry, or switch
  // provider, so an order can have several; at most one ends up "paid".
  payments: defineTable({
    orderId: v.id("orders"),
    provider: v.union(v.literal("toyyibpay"), v.literal("manual")),
    status: v.union(
      v.literal("created"), // row exists, provider not called yet
      v.literal("pending"), // shopper sent to the provider
      v.literal("paid"),
      v.literal("failed"),
      // The provider says paid, but not the amount we asked for.
      v.literal("needs_review")
    ),
    amount: v.number(), // RM we asked for
    reference: v.optional(v.string()), // provider's id, e.g. ToyyibPay BillCode
    redirectUrl: v.optional(v.string()),
    providerTransactionId: v.optional(v.string()),
    channel: v.optional(v.string()), // "FPX", "Credit Card", …
    amountReceived: v.optional(v.number()),
    failureReason: v.optional(v.string()),
    recordedBy: v.optional(v.id("users")), // manual payments only
    createdAt: v.number(),
    updatedAt: v.number(),
    paidAt: v.optional(v.number()),
  })
    .index("by_orderId", ["orderId"])
    .index("by_provider_and_reference", ["provider", "reference"]),
});
