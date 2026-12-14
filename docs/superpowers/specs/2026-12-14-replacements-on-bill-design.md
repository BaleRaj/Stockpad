# Replacement units on the bill: design

Date: 2026-12-14. The user approved the design message ("yes build it").

## Intent

When a customer gets a replacement unit, it must be on a bill, so StockPad treats it like any unit it sold:

- it can be found and returned later;
- its serial is checked against the machine;
- its warranty is on paper.

Whatever the customer walks out with, the shop can prove what it is and what is covered.

## How it works today

- A replacement is recorded only on the return, in `Return.replacementItemId` and `replacement_serial`.
- The Returns screen says "the replacement is marked sold on the same bill", but the replacement is on no bill. If it comes back, the Returns screen finds no bill and can't take it, and its warranty is recorded nowhere.
- Profit already counts the replacement. In `lib/returns.ts`, `returnImpact(REPLACED)` is the returned units' cost, minus the replacement's cost, minus any refund.
- The money lives on the original bill: what was paid, what is due, refunds and credit notes (`orderMoney`).
- The client's database has no replacement units yet. `replacementItemId` arrives with `migration_v3.sql`, which hasn't been run there, so there is no old data to fix.

## Approaches

1. **A new ₹0 bill.** This was the first suggestion: a replacement bill with its own number.
   - Rejected. It splits the customer's money across two bills, so refund caps, the amount paid per unit, dues and credit notes would all need logic that links the two bills.
   - A ₹0 bill would also inflate bill counts and appear in the sales export.
2. **A line on the original bill (chosen).** The replacement becomes a no-charge line on the original bill, linked to the return that gave it.
   - Money, refunds and dues stay where they are.
   - The tax part of the invoice doesn't change.
   - The printed bill gets a Replacements section.

## Design

- **Data:** add `OrderItem.fromReturnId`, a nullable link to `Return` (ON DELETE SET NULL). A line that has it is a replacement line.
  - Price, discount and line total are 0.
  - The serial, item details and warranty are copied as for a sale line.
  - This goes in `migration_v3.sql` as section 17.
- **Warranty choice in Returns > Replace:**
  - **Rest of the original warranty (until …).** This is the default when the replaced line has a warranty end date. It is stored as `warranty_period` "REST" with the replaced line's `warranty_until`.
  - **A fresh period from today,** using the usual codes, including "No warranty".
  - **When the replaced line has no warranty recorded,** the replacement gets the Settings default for its category. If there is no default, the counter must choose.
  - It prints as "Warranty until 14 Mar 2027 (rest of the original warranty)".
- **Returns API:**
  - On a replacement, the line is created in the same transaction as the return.
  - When looking a unit up, a replacement line is valued at what the customer paid for the unit it replaced, following chains of replacements.
  - A unit's serial and warranty come from its current line: the replacement line if there is one.
- **Printed bill:**
  - The items table, tax and totals show only the sale lines, exactly as issued.
  - Below them, a "Replacements" section lists, for each replacement: the date; which unit it replaced; the replacement's name, configuration, S/N, grade and condition; its warranty; and "No charge".
- **Reports:**
  - There is no new bill, so bill counts, sales and GST don't change.
  - Profit skips the cost of replacement lines, because the return already counts it. This applies in `orderProfit` and in the day closing margin.
  - The units-sold count in company analysis skips replacement lines.
  - The sales CSV marks replacement items "(replacement)", and the GST CSV leaves them out.
- **Screens:**
  - Bills & dues marks the replacement item.
  - A unit's history says "Given as a replacement on INV-… to …" with the date.
  - Returns > Replace gets the warranty choice and, after saving, a "Print bill" button. The help text becomes accurate.
- **Activity log:** the return's summary names the bill and the replacement's warranty.

## Not included

- Replacement bills with their own numbering, and GST documents for replacements. A replacement given without payment is not a supply.
- Filling in replacements made before this change, since the client has none.
- Any change to refund caps, which stay at the bill total, or to other return rules.

## Left to the builder

The exact wording and layout within the existing components, and the test data.
