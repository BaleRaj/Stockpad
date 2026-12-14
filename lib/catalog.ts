// lib/catalog.ts
// Item categories and statuses with display labels.

export const CATEGORIES = [
  { value: "LAPTOP", label: "Laptop", individual: true },
  { value: "DESKTOP", label: "Desktop / CPU", individual: true },
  { value: "MONITOR", label: "Monitor", individual: true },
  { value: "SERVER", label: "Server", individual: true },
  { value: "COMPONENT", label: "Component", individual: false },
  { value: "PERIPHERAL", label: "Peripheral", individual: false },
] as const;

export type CategoryValue = (typeof CATEGORIES)[number]["value"];
export const CATEGORY_VALUES = CATEGORIES.map(c => c.value) as [CategoryValue, ...CategoryValue[]];

export const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map(c => [c.value, c.label]));

/** Laptops, desktops, monitors and servers are tracked one unit per SKU; parts are counted by quantity. */
export function defaultStockType(category: string): "INDIVIDUAL" | "BULK_QTY" {
  return CATEGORIES.find(c => c.value === category)?.individual === false ? "BULK_QTY" : "INDIVIDUAL";
}

export const STATUS_LABEL: Record<string, string> = {
  IN_STOCK: "In stock",
  RESERVED: "Reserved",
  SOLD: "Sold",
  DAMAGED: "Damaged",
  UNDER_REPAIR: "Under repair",
  RETURNED: "Returned",
};

export const GRADE_LABEL: Record<string, string> = { A: "A · Excellent", B: "B · Good", C: "C · Fair" };
