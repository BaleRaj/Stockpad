// app/api/orders/route.ts

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { generateInvoiceNo } from "@/lib/ids";
import { z } from "zod";

const OrderSchema = z.object({
  customer:     z.object({ name: z.string().min(1), phone: z.string().optional() }),
  companyId:    z.string().optional(),
  payment_type: z.enum(["CASH", "GPAY", "CREDIT"]).default("CASH"),
  payment_ref:  z.string().optional(),
  is_gst:       z.boolean().default(false),
  buyer_gst:    z.string().optional(),
  gst_amount:   z.number().optional(),
  lines: z.array(z.object({
    itemId:     z.string(),
    quantity:   z.number().int().min(1),
    unit_price: z.number().positive(),
    discount:   z.number().min(0).default(0),
  })).min(1),
  notes: z.string().optional(),
});

export async function GET() {
  const orders = await db.order.findMany({
    include: {
      customer:    true,
      company:     true,
      order_items: { include: { item: true } },
      invoice:     true,
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(orders);
}

export async function POST(req: NextRequest) {
  const body   = await req.json();
  const parsed = OrderSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const { customer, companyId, payment_type, payment_ref, is_gst, buyer_gst, gst_amount, lines, notes } = parsed.data;

  // Validate stock
  const items = await db.item.findMany({ where: { id: { in: lines.map(l => l.itemId) } } });
  for (const line of lines) {
    const item = items.find(i => i.id === line.itemId);
    if (!item) return NextResponse.json({ error: `Item ${line.itemId} not found` }, { status: 400 });
    if (item.status !== "IN_STOCK") return NextResponse.json({ error: `${item.sku} is not in stock` }, { status: 400 });
    if (item.stock_type === "BULK_QTY" && item.quantity < line.quantity) return NextResponse.json({ error: `Not enough stock for ${item.sku}` }, { status: 400 });
  }

  // Create or find customer
  let cust = await db.customer.findFirst({ where: { phone: customer.phone || "__none__" } });
  if (!cust) cust = await db.customer.create({ data: customer });

  const invoiceNo = await generateInvoiceNo();
  const subtotal  = lines.reduce((s, l) => s + l.unit_price * l.quantity - l.discount, 0);
  const total     = subtotal + (gst_amount || 0);

  const order = await db.$transaction(async (tx) => {
    const order = await tx.order.create({
      data: {
        invoice_no:   invoiceNo,
        customerId:   cust!.id,
        companyId:    companyId || undefined,
        payment_type,
        payment_ref:  payment_ref || undefined,
        is_gst:       is_gst,
        buyer_gst:    buyer_gst || undefined,
        gst_amount:   gst_amount || undefined,
        total,
        notes,
        order_items: {
          create: lines.map(l => ({
            itemId:     l.itemId,
            quantity:   l.quantity,
            unit_price: l.unit_price,
            discount:   l.discount,
            line_total: l.unit_price * l.quantity - l.discount,
          })),
        },
      },
      include: { order_items: true },
    });

    for (const line of lines) {
      const item = items.find(i => i.id === line.itemId)!;
      if (item.stock_type === "INDIVIDUAL") {
        await tx.item.update({ where: { id: item.id }, data: { status: "SOLD" } });
      } else {
        await tx.item.update({ where: { id: item.id }, data: { quantity: item.quantity - line.quantity } });
      }
    }

    await tx.invoice.create({ data: { orderId: order.id } });
    return order;
  });

  return NextResponse.json(order, { status: 201 });
}
