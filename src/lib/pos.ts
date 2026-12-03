import { accounts, type Account, type FinanceState, type Sale, today } from "./model";
import { ledger, productStats, recipeFor, validateState } from "./finance";
import { activeCustomer, paymentTotal } from "./receivables";
import { quoteOrder, type DiscountInput, type DiscountBreakdown, type Voucher } from "./operations";
export type CartLine = { productId: string; qty: number };
export type Receipt = { id: string; date: string; lines: { productId: string; name: string; size: string; qty: number; price: number; amount: number }[]; payments: Record<Account, number>; total: number; credit?: number; customerId?: string; customerName?: string; actorName?: string; sample?: boolean; discount?:DiscountBreakdown; gift?:number; giftCode?:string; giftRemaining?:number; cashierId?:string; baristaId?:string; baristaName?:string; attendanceId?:string; dayId?:string };
export type CheckoutOptions = { customerId?: string; allowCredit?: boolean; actorId?: string; actorName?: string; discount?:DiscountInput; vouchers?:Voucher[]; giftCode?:string; giftAmount?:number; cashierId?:string; baristaId?:string; baristaName?:string; attendanceId?:string; dayId?:string };
export function catalog(s: FinanceState) {
  const stock = ledger(s).stock;
  return s.products.filter(p => !p.archived).map(p => { const stats = productStats(s, p, stock); return { id: p.id, name: p.name, size: p.size, kind: p.kind, price: p.price, capacity: stats.ready ? stats.capacity : 0 }; });
}
export function checkout(s: FinanceState, cart: CartLine[], payments: Record<Account, number>, id: string, date = today(), options:CheckoutOptions={}) {
  if (!Array.isArray(cart) || !cart.length || cart.length > 100 || new Set(cart.map(l => l.productId)).size !== cart.length) throw new Error("Add distinct products to your order.");
  if (date !== today()) throw new Error("POS sales use today's Manila business date.");
  const receipt: Receipt = { id, date, lines: [], payments, total: 0 };
  const quote=quoteOrder(s,cart,options.discount,options.vouchers,date);
  const lines: Sale["lines"] = cart.map(l => {
    const p = s.products.find(p => p.id === l.productId && !p.archived);
    if (!p || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 9999) throw new Error("Invalid product or quantity. Refresh the menu.");
    const recipe = p.kind === "coffee" ? recipeFor(s, p.id, date) : null;
    if (p.kind === "coffee" && !recipe) throw new Error(`${p.name} needs a recipe before it can be sold.`);
    const priced=quote.lines.find(x=>x.productId===p.id)!; const amount = priced.amount;
    receipt.lines.push({ productId: p.id, name: p.name, size: p.size, qty: l.qty, price: p.price, amount }); receipt.total += amount;
    return { productId: p.id, qty: l.qty, amount, recipeId: recipe?.id || "",...(priced.tax?{tax:priced.tax}:{}) };
  });
  const gift=options.giftAmount||0; if(!Number.isSafeInteger(gift)||gift<0)throw new Error("Invalid gift credit payment.");
  if(gift){const v=options.vouchers?.find(v=>v.code===options.giftCode?.trim().toUpperCase()&&v.kind==="gift"&&v.active);if(!v||v.balance<gift)throw new Error("Gift code is unavailable or has insufficient credit.");receipt.giftCode=v.code;receipt.giftRemaining=v.balance-gift;}
  const received=paymentTotal(payments),credit=receipt.total-received-gift;
  if (received+gift>receipt.total || receipt.total<0 || (credit>0&&!options.allowCredit)) throw new Error("Payments must match the total, or choose Serve / put on tab for the unpaid amount.");
  if(options.customerId){const customer=activeCustomer(s,options.customerId);receipt.customerId=customer.id;receipt.customerName=customer.name;}
  if(credit>0&&!receipt.customerId)throw new Error("Select a customer before serving an unpaid order.");
  receipt.credit=credit;receipt.actorName=options.actorName||"Cashier";
  receipt.discount=quote;receipt.gift=gift;receipt.cashierId=options.cashierId;receipt.baristaId=options.baristaId;receipt.baristaName=options.baristaName;receipt.attendanceId=options.attendanceId;receipt.dayId=options.dayId;
  const old = s.sales.find(x => x.date === date);
  const sale: Sale = old ? structuredClone(old) : { id: crypto.randomUUID(), date, lines: [], payments: { Cash: 0, GCash: 0, Bank: 0 }, note: "POS daily totals · see POS receipts" };
  for (const l of lines) { const existing = sale.lines.find(x => x.productId === l.productId && x.recipeId === l.recipeId); if (existing) { existing.qty += l.qty; existing.amount += l.amount; existing.tax=(existing.tax||0)+(l.tax||0); } else sale.lines.push(l); }
  for (const a of accounts) sale.payments[a] += payments[a];
  sale.credit=(sale.credit||0)+credit;
  sale.gift=(sale.gift||0)+gift;
  sale.orders||=[];sale.orders.push({id,lines:quote.lines.map(l=>({productId:l.productId,qty:l.qty,amount:l.amount,tax:l.tax})),received,gift,credit});
  // The finance validator checks shared ingredients together and rejects insufficient stock.
  const next=structuredClone(s);const index=next.sales.findIndex(x=>x.id===sale.id);if(index<0)next.sales.push(sale);else next.sales[index]=sale;
  if(credit>0)next.charges.push({id,customerId:receipt.customerId!,date,amount:credit,kind:"sale",saleId:sale.id,reference:"Order "+id.slice(0,8).toUpperCase(),actorId:options.actorId||"sample",actorName:options.actorName||"Sample cashier",createdAt:new Date().toISOString()});
  validateState(next);ledger(next);return { state:next, receipt };
}
export type DisplaySnapshot = { lines: { name: string; qty: number; amount: number }[]; total: number; status: "order" | "paid" | "on_tab" | "partially_paid" | "welcome"; sample: boolean; received?:number; remaining?:number; baristas?:string[]; baristaName?:string };
export function sanitizeDisplay(input: unknown): DisplaySnapshot {
  const x = input as DisplaySnapshot;
  if (!x || !Array.isArray(x.lines) || x.lines.length > 100 || !["order","paid","on_tab","partially_paid","welcome"].includes(x.status) || !Number.isSafeInteger(x.total) || x.total < 0) throw new Error("Invalid display order.");
  const lines = x.lines.map(l => {
    if (typeof l.name !== "string" || l.name.length > 200 || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > 9999 || !Number.isSafeInteger(l.amount) || l.amount < 0) throw new Error("Invalid display line.");
    return { name: l.name, qty: l.qty, amount: l.amount };
  });
  if (lines.reduce((n,l) => n + l.amount,0) !== x.total) throw new Error("Invalid display total.");
  const publicStaff:Pick<DisplaySnapshot,"baristas"|"baristaName">={};if(x.baristas!==undefined){if(!Array.isArray(x.baristas)||x.baristas.length>50||x.baristas.some(n=>typeof n!=="string"||n.length>80))throw new Error("Invalid barista names.");publicStaff.baristas=x.baristas;}if(x.baristaName!==undefined){if(typeof x.baristaName!=="string"||x.baristaName.length>80)throw new Error("Invalid barista name.");publicStaff.baristaName=x.baristaName;}
  if(x.received!==undefined||x.remaining!==undefined){const received=x.received,remaining=x.remaining;if(typeof received!=="number"||typeof remaining!=="number"||!Number.isSafeInteger(received)||!Number.isSafeInteger(remaining)||received<0||remaining<0||received+remaining!==x.total)throw new Error("Invalid display payments.");return {lines,total:x.total,status:x.status,sample:x.sample===true,received,remaining,...publicStaff};}
  return { lines, total: x.total, status: x.status, sample: x.sample === true,...publicStaff };
}
