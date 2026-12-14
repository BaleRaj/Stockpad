// app/api/purchases/route.ts
// Stock intake. Every purchase (supplier or customer buyback) creates one purchase
// record plus its items in a single transaction: either everything is saved or nothing is.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { formatSku, nextSkuNumber, withUniqueRetry } from "@/lib/ids";
import { isDateString, localDayRange, localNoon } from "@/lib/dates";
import { CATEGORY_VALUES } from "@/lib/catalog";
import { HttpError, jsonError, validationError, readJson } from "@/lib/http";
import { purchaseDue } from "@/lib/purchases";
import { withAuth, type AuthContext } from "@/lib/require-auth";
import { MODE_WORD, rupees } from "@/lib/money";
import { normalizeSerial } from "@/lib/item-text";
import { assertSerialsFree, quantityItemSerialError } from "@/lib/serials";

const text = z.string().trim().optional().transform(v => v || undefined);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();

const Line = z.object({
  category:         z.enum(CATEGORY_VALUES),
  stock_type:       z.enum(["INDIVIDUAL", "BULK_QTY"]),
  brand:            z.string().trim().min(1, "Brand is required"),
  model_name:       z.string().trim().min(1, "Model is required"),
  specs_summary:    text,
  serial_number:    text,
  // One per unit, in order, for items tracked one unit per SKU; blanks allowed. serial_number means entry 0.
  serial_numbers:   z.array(z.string().max(100, "A serial number can be at most 100 characters")).max(500).optional(),
  processor:        text,
  ram_size:         text,
  storage:          text,
  display_size:     text,
  operating_system: text,
  hsn_code:         text,
  grade:            z.enum(["A", "B", "C"]).optional(),
  condition_notes:  text,
  quantity:         z.number().int().min(1).max(500).default(1),
  min_quantity:     z.number().int().min(0).default(1),
  cost_price:       z.number().positive("Cost price must be more than 0"),
  selling_price:    z.number().positive("Selling price must be more than 0"),
});
type LineInput = z.infer<typeof Line>;

/** The serial of each unit of a line, in order; null where none was entered. */
function lineSerials(l: Pick<LineInput, "serial_numbers" | "serial_number">): (string | null)[] {
  return (l.serial_numbers ?? (l.serial_number ? [l.serial_number] : [])).map(normalizeSerial);
}

const Bulk = z.object({
  kind:          z.literal("BULK"),
  companyId:     text,
  supplier_name: text,
  location:      text,
  date,
  payment_type:  z.enum(["CASH", "GPAY", "BANK", "CREDIT"]).default("CASH"),
  notes:         text,
  lines:         z.array(Line).min(1, "Add at least one item"),
});

const Buyback = z.object({
  kind:         z.literal("BUYBACK"),
  seller:       z.object({ name: z.string().trim().min(1, "Seller name is required"), phone: text }),
  date,
  payment_type: z.enum(["CASH", "GPAY", "BANK"]).default("CASH"),
  notes:        text,
  item:         Line,
});

const PurchaseSchema = z.discriminatedUnion("kind", [Bulk, Buyback]);

// GET /api/purchases?from=YYYY-MM-DD&to=YYYY-MM-DD  — purchase history
// GET /api/purchases?due=1                          — every purchase still owed to a supplier
async function handleGET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const from = sp.get("from"), to = sp.get("to"), dueOnly = sp.get("due") === "1";
  const purchases = await db.bulkPurchase.findMany({
    where: dueOnly ? { payment_type: "CREDIT" } : {
      ...(isDateString(from) || isDateString(to) ? {
        date: {
          ...(isDateString(from) ? { gte: localDayRange(from).gte } : {}),
          ...(isDateString(to) ? { lt: localDayRange(to).lt } : {}),
        },
      } : {}),
    },
    include: {
      company: true,
      items: { select: { id: true, sku: true, brand: true, model_name: true, quantity: true, source_type: true, bought_from: true } },
      payments: { orderBy: { date: "asc" } },
    },
    orderBy: { date: "desc" },
    take: dueOnly ? undefined : 300,
  });
  const rows = purchases.map(p => ({ ...p, ...purchaseDue(p) }));
  return NextResponse.json(dueOnly ? rows.filter(r => r.due > 0) : rows);
}

// POST /api/purchases
async function handlePOST(req: NextRequest, _ctx: unknown, auth: AuthContext) {
  try {
    const parsed = PurchaseSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const p = parsed.data;

    if (p.kind === "BULK" && !p.companyId && !p.supplier_name) {
      throw new HttpError(400, "Select a supplier company or type the supplier name");
    }
    let supplierName = p.kind === "BULK" ? (p.supplier_name ?? "") : p.seller.name;
    if (p.kind === "BULK" && p.companyId) {
      const company = await db.company.findUnique({ where: { id: p.companyId } });
      if (!company) throw new HttpError(400, "Selected company no longer exists");
      supplierName = company.name;
    }

    const lines: LineInput[] = p.kind === "BULK" ? p.lines : [{ ...p.item, quantity: 1 }];
    const unitsOf = (l: LineInput) => l.quantity;
    const totalCost = lines.reduce((a, l) => a + l.cost_price * unitsOf(l), 0);
    const purchaseDate = p.date ? localNoon(p.date) : new Date();
    for (const l of lines) {
      const serials = lineSerials(l);
      if (l.stock_type === "BULK_QTY" && serials.some(Boolean)) throw quantityItemSerialError(`${l.brand} ${l.model_name}`);
      if (serials.length > l.quantity) throw new HttpError(400, `More serial numbers than units for ${l.brand} ${l.model_name}`);
    }

    const result = await withUniqueRetry(() => db.$transaction(async tx => {
      let boughtFromId: string | undefined;
      if (p.kind === "BUYBACK") {
        const phone = p.seller.phone;
        let customer = phone ? await tx.customer.findFirst({ where: { phone } }) : null;
        if (!customer) customer = await tx.customer.create({ data: { name: p.seller.name, phone } });
        boughtFromId = customer.id;
      }

      const purchase = await tx.bulkPurchase.create({
        data: {
          companyId:     p.kind === "BULK" ? p.companyId : undefined,
          supplier_name: p.kind === "BULK" ? p.supplier_name : p.seller.name,
          location:      p.kind === "BULK" ? p.location : undefined,
          date:          purchaseDate,
          total_cost:    totalCost,
          payment_type:  p.payment_type,
          notes:         p.kind === "BUYBACK" ? (p.notes ? `Buyback · ${p.notes}` : "Buyback") : p.notes,
        },
      });

      await assertSerialsFree(tx, lines.flatMap(l => lineSerials(l).filter((s): s is string => !!s)));

      let n = await nextSkuNumber(tx);
      const items = [];
      for (const line of lines) {
        const { serial_numbers, ...l } = line; // serial_numbers is not an item column
        const serials = lineSerials({ serial_numbers, serial_number: l.serial_number });
        // Individual units (laptops, monitors...) get one SKU each; quantity items get one SKU for the lot.
        const copies = l.stock_type === "INDIVIDUAL" ? l.quantity : 1;
        for (let c = 0; c < copies; c++) {
          items.push(await tx.item.create({
            data: {
              ...l,
              serial_number: l.stock_type === "INDIVIDUAL" ? serials[c] ?? null : null,
              quantity:      l.stock_type === "INDIVIDUAL" ? 1 : l.quantity,
              min_quantity:  l.stock_type === "INDIVIDUAL" ? 1 : l.min_quantity,
              grade:         l.stock_type === "INDIVIDUAL" ? l.grade : undefined,
              sku:           formatSku(n++),
              source_type:   p.kind === "BULK" ? "BULK" : "BUYBACK",
              bulkPurchaseId: purchase.id,
              boughtFromId,
            },
          }));
        }
      }
      return { purchase, items };
    }, { timeout: 30000 }));

    const skus = result.items.map(i => i.sku);
    const skuText = skus.length > 6 ? `${skus[0]} to ${skus[skus.length - 1]}` : skus.join(", ");
    auth.log({
      action: "purchase.create",
      summary: p.kind === "BULK"
        ? `Bought ${lines.reduce((a, l) => a + l.quantity, 0)} unit(s) from ${supplierName} for ${rupees(totalCost)} (${MODE_WORD[p.payment_type]}): ${skuText}`
        : `Bought back ${lines[0].brand} ${lines[0].model_name} from ${supplierName} for ${rupees(totalCost)} (${MODE_WORD[p.payment_type]}): ${skuText}`,
      entityType: "purchase", entityId: result.purchase.id,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

export const GET = withAuth(handleGET, "purchases");
export const POST = withAuth(handlePOST, "purchases");
