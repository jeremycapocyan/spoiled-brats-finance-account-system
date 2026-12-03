import { accounts, today, type FinanceState, type Account } from "./model";

export function customerBalances(s: FinanceState, end = today()) {
  const payments = s.customerPayments.filter(p => p.date <= end);
  const used = new Map<string, number>();
  for (const p of payments) for (const a of p.allocations) used.set(a.chargeId, (used.get(a.chargeId) || 0) + a.amount);
  return s.customers.map(c => {
    const charges = s.charges.filter(x => x.customerId === c.id && x.date <= end);
    const outstanding = charges.filter(x => x.amount > (used.get(x.id) || 0)).sort((a,b) => a.date.localeCompare(b.date) || (Date.parse(a.createdAt)-Date.parse(b.createdAt)) || a.id.localeCompare(b.id));
    const charged = charges.reduce((n,x) => n+x.amount,0), paid = charges.reduce((n,x) => n+(used.get(x.id)||0),0);
    return { ...c, charged, paid, balance: charged-paid, oldest: outstanding[0]?.date || "", days: outstanding.length ? Math.floor((Date.parse(end)-Date.parse(outstanding[0].date))/86400000) : 0, status: !charged ? "No balance" : paid === charged ? "Settled" : paid ? "Partially paid" : "Unpaid" };
  });
}
export function accountMovements(s: FinanceState, start: string, end: string) {
  const rows: { id: string; date: string; account: Account; amount: number; source: string; description: string }[] = [];
  for (const x of s.sales) for (const a of accounts) if (x.payments[a]) rows.push({id:x.id+a,date:x.date,account:a,amount:x.payments[a],source:"Sale receipts",description:x.note||"Daily sales"});
  for (const p of s.customerPayments) for (const a of accounts) if (p.payments[a]) rows.push({id:p.id+a,date:p.date,account:a,amount:p.payments[a],source:"Tab collection",description:(s.customers.find(c=>c.id===p.customerId)?.name||"Customer")+" · "+p.id.slice(0,8)});
  for (const x of s.expenses) rows.push({id:x.id,date:x.date,account:x.account,amount:-x.amount,source:"Expense",description:x.description});
  for (const x of s.purchases) rows.push({id:x.id,date:x.date,account:x.account,amount:-x.total,source:"Stock purchase",description:x.reference||s.items.find(i=>i.id===x.itemId)?.name||"Stock"});
  for (const x of s.cash) {
    rows.push({id:x.id,date:x.date,account:x.account,amount:["opening","contribution"].includes(x.kind)?x.amount:-x.amount,source:x.kind,description:x.note});
    if (x.kind==="transfer") rows.push({id:x.id+"in",date:x.date,account:x.destination,amount:x.amount,source:"transfer",description:x.note});
  }
  return rows.filter(x=>x.date>=start&&x.date<=end).sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
}
