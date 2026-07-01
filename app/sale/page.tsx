"use client";
import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import CompanySearch from "@/components/CompanySearch";

const rs  = (n: number) => "₹" + Number(n).toLocaleString("en-IN");
const inp: React.CSSProperties = { padding: "7px 10px", border: "1px solid #ddd", borderRadius: 7, fontSize: 13, width: "100%", boxSizing: "border-box" };
const lbl: React.CSSProperties = { fontSize: 12, color: "#666", display: "block", marginBottom: 4 };

const GST_RATE = 0.18; // 18% GST

export default function Sale() {
  const [allItems, setAllItems] = useState<any[]>([]);
  const [cart, setCart]           = useState<any[]>([]);
  const [custName, setCustName]   = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [companyId, setCompanyId] = useState("");
  // Payment
  const [paymentType, setPaymentType] = useState<"CASH" | "GPAY" | "CREDIT">("CASH");
  const [paymentRef, setPaymentRef]   = useState("");
  const [isGst, setIsGst]             = useState(false);
  const [buyerGst, setBuyerGst]       = useState("");
  const [scanVal, setScanVal]         = useState("");
  const [scanErr, setScanErr]         = useState("");
  const [saving, setSaving]           = useState(false);
  const [done, setDone]               = useState<any>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const router  = useRouter();

  useEffect(() => {
    fetch("/api/items?status=IN_STOCK").then(r => r.json()).then(setAllItems);
  }, []);


  function addToCart(sku: string) {
    const item = allItems.find(i => i.sku === sku.toUpperCase().trim());
    if (!item) { setScanErr(`"${sku}" not found`); return; }
    if (item.status !== "IN_STOCK") { setScanErr(`${item.sku} is ${item.status}`); return; }
    setScanErr("");
    if (item.stock_type === "BULK_QTY") {
      const ex = cart.find(c => c.sku === item.sku);
      if (ex) {
        if (ex.qty >= item.quantity) { setScanErr(`Only ${item.quantity} in stock`); return; }
        setCart(p => p.map(c => c.sku === item.sku ? { ...c, qty: c.qty + 1, total: c.unitPrice * (c.qty + 1) } : c));
      } else {
        setCart(p => [...p, { id: item.id, sku: item.sku, name: `${item.brand} ${item.model_name}`, type: "BULK_QTY", qty: 1, unitPrice: Number(item.selling_price), total: Number(item.selling_price), cost: Number(item.cost_price), maxQty: item.quantity }]);
      }
    } else {
      if (cart.find(c => c.sku === item.sku)) { setScanErr(`${item.sku} already in cart`); return; }
      setCart(p => [...p, { id: item.id, sku: item.sku, name: `${item.brand} ${item.model_name}`, type: "INDIVIDUAL", qty: 1, unitPrice: Number(item.selling_price), total: Number(item.selling_price), cost: Number(item.cost_price), maxQty: 1 }]);
    }
    setScanVal(""); scanRef.current?.focus();
  }

  function handleScan(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    addToCart(scanVal);
  }

  function updateQty(sku: string, qty: number) {
    if (qty < 1) return;
    setCart(p => p.map(c => c.sku === sku ? { ...c, qty, total: c.unitPrice * qty } : c));
  }

  function updatePrice(sku: string, price: number) {
    setCart(p => p.map(c => c.sku === sku ? { ...c, unitPrice: price, total: price * c.qty } : c));
  }

  function removeFromCart(sku: string) { setCart(p => p.filter(c => c.sku !== sku)); }

  const subtotal  = cart.reduce((a, c) => a + c.total, 0);
  const gstAmount = isGst ? subtotal * GST_RATE : 0;
  const grandTotal = subtotal + gstAmount;

  async function checkout() {
    if (!custName) { alert("Enter customer name"); return; }
    if (!cart.length) { alert("Cart is empty"); return; }
    if (paymentType === "GPAY" && !paymentRef) { alert("Enter UPI / GPay reference number"); return; }
    if (isGst && !buyerGst) { alert("Enter buyer GST number for GST invoice"); return; }
    setSaving(true);
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer:     { name: custName, phone: custPhone },
        companyId:    companyId || undefined,
        payment_type: paymentType,
        payment_ref:  paymentRef || undefined,
        is_gst:       isGst,
        buyer_gst:    isGst ? buyerGst : undefined,
        gst_amount:   isGst ? gstAmount : undefined,
        lines: cart.map(c => ({ itemId: c.id, quantity: c.qty, unit_price: c.unitPrice, discount: 0 })),
      }),
    });
    setSaving(false);
    if (!res.ok) { const err = await res.json(); alert(err.error || "Failed"); return; }
    const order = await res.json();
    setDone({ order, cart: [...cart], custName, subtotal, gstAmount, grandTotal, paymentType, paymentRef, isGst, buyerGst });
    setCart([]); setCustName(""); setCustPhone(""); setCompanyId(""); setPaymentType("CASH"); setPaymentRef(""); setIsGst(false); setBuyerGst("");
  }

  // ── Success screen ──────────────────────────────────────
  if (done) {
    return (
      <div style={{ maxWidth: 560, margin: "2rem auto" }}>
        <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "2rem", textAlign: "center" }}>
          <div style={{ width: 52, height: 52, borderRadius: "50%", background: "#e8f5e9", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 1rem", fontSize: 22 }}>✓</div>
          <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>Sale complete!</h2>
          <p style={{ color: "#888", fontSize: 13, marginBottom: "1.5rem" }}>
            {done.order.invoice_no} · {new Date().toLocaleDateString("en-IN")} ·{" "}
            <span style={{ fontWeight: 600, color: done.paymentType === "CASH" ? "#2e7d32" : done.paymentType === "GPAY" ? "#1565c0" : "#c62828" }}>
              {done.paymentType}{done.paymentRef ? ` — ${done.paymentRef}` : ""}
            </span>
          </p>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginBottom: "1rem", textAlign: "left" }}>
            <thead><tr style={{ background: "#fafafa" }}>
              {["Item", "Qty", "Price", "Total"].map(h => <th key={h} style={{ padding: "6px 8px", fontSize: 12, color: "#555", borderBottom: "1px solid #eee" }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {done.cart.map((c: any) => (
                <tr key={c.sku} style={{ borderBottom: "1px solid #f5f5f5" }}>
                  <td style={{ padding: "6px 8px" }}>{c.name}</td>
                  <td style={{ padding: "6px 8px" }}>{c.qty}</td>
                  <td style={{ padding: "6px 8px" }}>{rs(c.unitPrice)}</td>
                  <td style={{ padding: "6px 8px", fontWeight: 600 }}>{rs(c.total)}</td>
                </tr>
              ))}
              {done.isGst && <>
                <tr><td colSpan={3} style={{ padding: "6px 8px", textAlign: "right", color: "#555" }}>Subtotal</td><td style={{ padding: "6px 8px" }}>{rs(done.subtotal)}</td></tr>
                <tr><td colSpan={3} style={{ padding: "6px 8px", textAlign: "right", color: "#555" }}>GST 18%</td><td style={{ padding: "6px 8px" }}>{rs(done.gstAmount)}</td></tr>
              </>}
              <tr><td colSpan={3} style={{ padding: "10px 8px", fontWeight: 700, textAlign: "right" }}>Total</td><td style={{ padding: "10px 8px", fontWeight: 700, fontSize: 16 }}>{rs(done.grandTotal)}</td></tr>
            </tbody>
          </table>
          <div style={{ display: "flex", gap: 8 }}>
            <a href={`/api/orders/${done.order.id}/invoice`} target="_blank"
              style={{ flex: 1, padding: "10px", background: "#000", color: "#fff", textDecoration: "none", borderRadius: 8, fontSize: 13, fontWeight: 600, textAlign: "center" }}>
              📄 {done.isGst ? "GST Invoice" : "Invoice"}
            </a>
            <button onClick={() => setDone(null)}
              style={{ flex: 1, padding: "10px", background: "#f5f5f5", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
              New sale
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Sale form ───────────────────────────────────────────
  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: "1.25rem" }}>New sale</h1>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: "1.5rem", alignItems: "start" }}>
        {/* Left */}
        <div>
          {/* Customer */}
          <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.25rem", marginBottom: "1rem" }}>
            <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Customer details</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px,1fr))", gap: 12 }}>
              <div style={{ gridColumn: "1/-1" }}>
                <label style={lbl}>Company (from masters)</label>
                <CompanySearch
                  type="BUYER"
                  value={companyId}
                  onChange={company => {
                    setCompanyId(company?.id || "");
                    if (company?.name) setCustName(company.name);
                    if (company?.gst_number) { setBuyerGst(company.gst_number); setIsGst(true); }
                  }}
                  placeholder="Type company name or short form (e.g. SCW)..."
                />
              </div>
              <div>
                <label style={lbl}>Customer name *</label>
                <input value={custName} onChange={e => setCustName(e.target.value)} placeholder="Priya Sharma..." style={inp} />
              </div>
              <div>
                <label style={lbl}>Phone</label>
                <input value={custPhone} onChange={e => setCustPhone(e.target.value)} placeholder="98XXXXXXXX" style={inp} />
              </div>
            </div>
          </div>

          {/* Payment */}
          <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.25rem", marginBottom: "1rem" }}>
            <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Payment details</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px,1fr))", gap: 12 }}>
              <div>
                <label style={lbl}>Payment type</label>
                <div style={{ display: "flex", gap: 8 }}>
                  {(["CASH", "GPAY", "CREDIT"] as const).map(t => (
                    <button key={t} onClick={() => setPaymentType(t)}
                      style={{
                        flex: 1, padding: "8px", border: "1px solid",
                        borderColor: paymentType === t ? (t === "CASH" ? "#2e7d32" : t === "GPAY" ? "#1565c0" : "#c62828") : "#ddd",
                        borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: paymentType === t ? 700 : 400,
                        background: paymentType === t ? (t === "CASH" ? "#e8f5e9" : t === "GPAY" ? "#e3f2fd" : "#fdecea") : "#fff",
                        color: paymentType === t ? (t === "CASH" ? "#2e7d32" : t === "GPAY" ? "#1565c0" : "#c62828") : "#555",
                      }}>
                      {t === "CASH" ? "💵 Cash" : t === "GPAY" ? "📱 GPay" : "🔖 Credit"}
                    </button>
                  ))}
                </div>
              </div>
              {paymentType === "GPAY" && (
                <div>
                  <label style={lbl}>UPI / GPay reference number *</label>
                  <input value={paymentRef} onChange={e => setPaymentRef(e.target.value)} placeholder="Transaction ID..." style={inp} />
                </div>
              )}
              {paymentType === "CREDIT" && (
                <div>
                  <label style={lbl}>Credit reference / notes</label>
                  <input value={paymentRef} onChange={e => setPaymentRef(e.target.value)} placeholder="PO number, cheque no..." style={inp} />
                </div>
              )}
            </div>

            {/* GST toggle */}
            <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 12 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 13 }}>
                <input type="checkbox" checked={isGst} onChange={e => setIsGst(e.target.checked)} style={{ width: 16, height: 16 }} />
                GST invoice (18%)
              </label>
              {isGst && (
                <input value={buyerGst} onChange={e => setBuyerGst(e.target.value)} placeholder="Buyer GST number *" style={{ ...inp, maxWidth: 220 }} />
              )}
            </div>
            {isGst && (
              <p style={{ fontSize: 12, color: "#1565c0", marginTop: 6 }}>
                GST @ 18% will be added to the invoice. Subtotal + GST = Grand total.
              </p>
            )}
          </div>

          {/* Scan */}
          <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.25rem" }}>
            <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Scan items</h2>
            <input ref={scanRef} value={scanVal} onChange={e => setScanVal(e.target.value)} onKeyDown={handleScan}
              placeholder="🔫 Scan barcode or type SKU + Enter (e.g. ITEM-001)" style={{ ...inp, fontSize: 14 }} autoFocus />
            {scanErr && <p style={{ fontSize: 12, color: "#c62828", marginTop: 6 }}>{scanErr}</p>}
            <p style={{ fontSize: 12, color: "#888", marginTop: 8 }}>USB barcode scanner types + presses Enter automatically.</p>
            <div style={{ marginTop: "0.75rem" }}>
              <p style={{ fontSize: 12, color: "#666", marginBottom: 6 }}>Or click to add:</p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {allItems.slice(0, 8).map(i => (
                  <button key={i.id} onClick={() => addToCart(i.sku)}
                    style={{ fontSize: 11, padding: "3px 10px", border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fafafa" }}>
                    <span style={{ fontFamily: "monospace" }}>{i.sku}</span> · {i.brand} {i.model_name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Cart */}
        <div style={{ background: "#fff", border: "1px solid #eee", borderRadius: 12, padding: "1.25rem", position: "sticky", top: 80 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: "0.75rem" }}>Cart {cart.length > 0 && `(${cart.length})`}</h2>
          {!cart.length && <p style={{ fontSize: 13, color: "#888", textAlign: "center", padding: "1.5rem 0" }}>Scan items to add</p>}

          {cart.map(c => (
            <div key={c.sku} style={{ borderBottom: "1px solid #f5f5f5", paddingBottom: "0.75rem", marginBottom: "0.75rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <div>
                  <p style={{ fontSize: 13, fontWeight: 600, margin: 0 }}>{c.name}</p>
                  <p style={{ fontSize: 11, fontFamily: "monospace", color: "#888", margin: 0 }}>{c.sku}</p>
                </div>
                <button onClick={() => removeFromCart(c.sku)} style={{ background: "none", border: "none", color: "#c62828", cursor: "pointer", fontSize: 16, padding: 0 }}>✕</button>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                {c.type === "BULK_QTY" && (
                  <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    <button onClick={() => updateQty(c.sku, c.qty - 1)} style={{ width: 28, height: 28, border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff" }}>−</button>
                    <span style={{ fontSize: 13, minWidth: 24, textAlign: "center" }}>{c.qty}</span>
                    <button onClick={() => c.qty < c.maxQty && updateQty(c.sku, c.qty + 1)} style={{ width: 28, height: 28, border: "1px solid #ddd", borderRadius: 6, cursor: "pointer", background: "#fff" }}>+</button>
                  </div>
                )}
                <span style={{ fontSize: 12, color: "#888" }}>@</span>
                <input type="number" value={c.unitPrice} onChange={e => updatePrice(c.sku, Number(e.target.value))}
                  style={{ width: 90, padding: "4px 8px", border: "1px solid #ddd", borderRadius: 6, fontSize: 13 }} />
                <span style={{ fontSize: 13, fontWeight: 700, marginLeft: "auto" }}>{rs(c.total)}</span>
              </div>
            </div>
          ))}

          {cart.length > 0 && <>
            <div style={{ borderTop: "2px solid #f0f0f0", paddingTop: "0.75rem", marginTop: 4 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span style={{ fontSize: 13, color: "#555" }}>Subtotal</span>
                <span style={{ fontSize: 13 }}>{rs(subtotal)}</span>
              </div>
              {isGst && (
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <span style={{ fontSize: 13, color: "#1565c0" }}>GST 18%</span>
                  <span style={{ fontSize: 13, color: "#1565c0" }}>+ {rs(gstAmount)}</span>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span style={{ fontWeight: 700 }}>Grand Total</span>
                <span style={{ fontWeight: 700, fontSize: 18 }}>{rs(grandTotal)}</span>
              </div>
              <p style={{ fontSize: 12, color: "#2e7d32", marginBottom: "0.75rem" }}>
                Profit: {rs(cart.reduce((a, c) => a + (c.unitPrice - c.cost) * c.qty, 0))}
              </p>
            </div>
            <button onClick={checkout} disabled={saving}
              style={{ width: "100%", padding: "12px", background: "#000", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 14, fontWeight: 700 }}>
              {saving ? "Processing..." : `✅ Confirm ${paymentType} sale`}
            </button>
          </>}
        </div>
      </div>
    </div>
  );
}
