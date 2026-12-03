import { accounts, type Account, type Attendance, type FinanceState, type OrderAllocation, today } from "./model";
import { ledger, planProduction, productStats, report, validDate } from "./finance";
import { manilaDate, workedMinutes } from "./attendance";

export function ensure(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
export const validMoney = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 1e12;
export type DiscountInput = { kind: "none" | "manual" | "promo" | "senior" | "pwd"; mode?: "percent" | "fixed"; value?: number; reason?: string; code?: string; eligible?: {productId:string;qty:number}[]; beneficiary?: string; identification?: string };
export type DiscountBreakdown = { kind: DiscountInput["kind"]; subtotal: number; discount: number; vatExempt: number; tax: number; total: number; reason: string; code: string; beneficiary?: string; identification?: string; lines: { productId:string; qty:number; amount:number; discount:number; tax:number }[] };
export type Voucher = { id:string; code:string; kind:"promo"|"gift"; active:boolean; mode:"percent"|"fixed"; value:number; products:string[]; start:string; end:string; limit:number; used:number; balance:number; issued:number };
export type PayRate = { id:string; employeeId:string; effective:string; basis:"hourly"|"daily"; amount:number; standardMinutes:number };
export type PayRun = { id:string; employeeId:string; name:string; start:string; end:string; minutes:number; basic:number; additions:number; deductions:number; net:number; note:string; attendance:{id:string;clockIn:string;clockOut:string;breakMinutes:number;minutes:number;rate:PayRate}[]; approvedBy:string; createdAt:string };
export type PayrollPayment = { id:string; runId:string; date:string; amount:number; account:Account; actorName:string };
export type BusinessDay = { id:string; date:string; openedAt:string; openedBy:string; openingCash:number; expectedOpening:number; openingReason:string; closedAt:string|null; closedBy:string|null };
export type ShiftReport = { id:string; dayId:string; date:string; createdAt:string; reporterId:string; reporter:string; kind:"handover"|"close"; financeRevision:number; cashExpected:number; cashCounted:number; cashVariance:number; note:string; stock:{itemId:string;name:string;unit:string;expected:number;counted:number|null;variance:number|null}[]; sales:number; receipts:number; collections:number; credit:number; expenses:number; discounts:number; giftIssued:number; giftRedeemed:number; staffSales?:{cashier:string;barista:string;orders:number;sales:number}[]; alert:boolean; reviewedBy?:string; reviewedAt?:string };
export type FundName = "replenishment"|"operating"|"unallocated"|"tax";
export type FundMove = { id:string; date:string; from:FundName; to:FundName; amount:number; reason:string; actorName:string };
export type FundConfig = { enabled:boolean; activatedAt:string; excludedOrders:string[]; excludedSales:string[]; excludedPayments:string[]; excludedPurchases:string[]; excludedExpenses:string[] };
export type OperationsState = { vouchers:Voucher[]; rates:PayRate[]; runs:PayRun[]; payouts:PayrollPayment[]; days:BusinessDay[]; reports:ShiftReport[]; fund:FundConfig; fundMoves:FundMove[]; fundRebalances:{id:string;date:string;reason:string;before:number[];after:number[]}[] };
export const emptyOperations = (): OperationsState => ({vouchers:[],rates:[],runs:[],payouts:[],days:[],reports:[],fund:{enabled:false,activatedAt:"",excludedOrders:[],excludedSales:[],excludedPayments:[],excludedPurchases:[],excludedExpenses:[]},fundMoves:[],fundRebalances:[]});

/** Distribute integer centavos deterministically without rounding money away. */
export function distribute(total:number, weights:number[]) {
  const sum=weights.reduce((a,b)=>a+b,0); if(!sum)return weights.map(()=>0);
  const values=weights.map(w=>Math.floor(total*w/sum));let remaining=total-values.reduce((a,b)=>a+b,0);
  weights.map((w,i)=>({i,remainder:total*w/sum-values[i]})).sort((a,b)=>b.remainder-a.remainder||a.i-b.i).forEach(x=>{if(remaining>0){values[x.i]++;remaining--;}});return values;
}
export function quoteOrder(s:FinanceState, lines:{productId:string;qty:number}[], input:DiscountInput={kind:"none"}, vouchers:Voucher[]=[], date=today()):DiscountBreakdown {
  ensure(Array.isArray(lines)&&lines.length>0&&lines.length<=100&&new Set(lines.map(l=>l.productId)).size===lines.length,"Add distinct products to the order.");
  ensure(input&&["none","manual","promo","senior","pwd"].includes(input.kind),"Invalid discount.");
  const cart=lines.map(l=>{const p=s.products.find(p=>p.id===l.productId&&!p.archived);ensure(p&&Number.isInteger(l.qty)&&l.qty>0&&l.qty<=9999,"Invalid product or quantity.");return {...l,price:p.price,gross:p.price*l.qty};});
  let mode=input.mode,value=input.value||0,eligible=cart.map(l=>l.gross),code="",reason=String(input.reason||"").trim();
  const statutory=input.kind==="senior"||input.kind==="pwd",vat=s.settings.taxStatus==="vat";
  if(statutory){
    ensure(s.settings.taxStatus==="vat"||s.settings.taxStatus==="non-vat","Confirm the shop's VAT status in Discounts settings before Senior/PWD sales.");
    ensure(typeof input.beneficiary==="string"&&input.beneficiary.trim().length>0&&input.beneficiary.length<=150&&typeof input.identification==="string"&&input.identification.trim().length>0&&input.identification.length<=100,"Enter the beneficiary name and verified Senior/PWD ID.");
    ensure(Array.isArray(input.eligible)&&input.eligible.length>0&&new Set(input.eligible.map(x=>x.productId)).size===input.eligible.length,"Select the beneficiary's eligible quantities.");
    for(const e of input.eligible){const line=cart.find(l=>l.productId===e.productId);ensure(line&&Number.isInteger(e.qty)&&e.qty>0&&e.qty<=line.qty,"Check eligible personal-consumption quantities.");}
    eligible=cart.map(l=>l.price*(input.eligible?.find(e=>e.productId===l.productId)?.qty||0));mode="percent";value=20;
  } else if(input.kind==="promo"){
    const v=vouchers.find(v=>v.kind==="promo"&&v.code===String(input.code||"").trim().toUpperCase());
    ensure(v&&v.active&&v.start<=date&&(!v.end||v.end>=date)&&(!v.limit||v.used<v.limit),"Promo code is unavailable, expired, or fully used.");
    mode=v.mode;value=v.value;code=v.code;eligible=cart.map(l=>!v.products.length||v.products.includes(l.productId)?l.gross:0);ensure(eligible.some(Boolean),"This voucher does not apply to these products.");
  } else if(input.kind==="manual")ensure(reason.length>0&&reason.length<=500,"Enter a manual-discount reason.");
  if(input.kind!=="none")ensure((mode==="percent"&&Number.isFinite(value)&&value>0&&value<=100)||(mode==="fixed"&&validMoney(value)&&value>0),"Enter a valid discount amount or percentage.");
  const exemptions=eligible.map(e=>statutory&&vat?e-Math.round(e/1.12):0);
  let bases=eligible.map((e,i)=>e-exemptions[i]);const base=bases.reduce((n,v)=>n+v,0);
  let discount=input.kind==="none"?0:mode==="percent"?Math.round(base*value/100):Math.min(value,base),appliedKind=input.kind,applyStatutory=statutory;
  if(statutory&&input.code?.trim()){
    const personal=input.eligible!.map(l=>({productId:l.productId,qty:l.qty}));
    const promo=quoteOrder(s,personal,{kind:"promo",code:input.code},vouchers,date);
    if(promo.discount>discount+exemptions.reduce((n,x)=>n+x,0)){appliedKind="promo";applyStatutory=false;discount=promo.discount;code=promo.code;reason="More favorable eligible promotional benefit selected instead of statutory discount";exemptions.fill(0);bases=cart.map(l=>promo.lines.find(p=>p.productId===l.productId)?.discount||0);}
  }
  const discounts=distribute(discount,bases);
  const result=cart.map((l,i)=>{const amount=l.gross-exemptions[i]-discounts[i];const taxable=applyStatutory?l.gross-eligible[i]:amount;return {productId:l.productId,qty:l.qty,amount,discount:discounts[i],tax:vat?taxable-Math.round(taxable/1.12):0};});
  const subtotal=cart.reduce((n,l)=>n+l.gross,0),vatExempt=exemptions.reduce((n,x)=>n+x,0),tax=result.reduce((n,l)=>n+l.tax,0);
  return {kind:appliedKind,subtotal,discount,vatExempt,tax,total:subtotal-discount-vatExempt,reason,code,...(statutory?{beneficiary:input.beneficiary!.trim(),identification:input.identification!.trim()}:{}),lines:result};
}
export function validateVoucher(v:Voucher,s:FinanceState){
  ensure(v&&typeof v.code==="string"&&/^[A-Z0-9-]{4,40}$/.test(v.code)&&["promo","gift"].includes(v.kind)&&typeof v.active==="boolean","Use a unique 4–40 character voucher code (letters, numbers or hyphens).");
  ensure(Array.isArray(v.products)&&v.products.every(id=>s.products.some(p=>p.id===id))&&Number.isSafeInteger(v.limit)&&v.limit>=0,"Check voucher products and usage limit.");
  if(v.kind==="promo")ensure(validDate(v.start)&&(!v.end||validDate(v.end)&&v.end>=v.start)&&((v.mode==="percent"&&Number.isFinite(v.value)&&v.value>0&&v.value<=100)||(v.mode==="fixed"&&validMoney(v.value)&&v.value>0)),"Check promo dates and discount value.");
  else ensure(!v.end&&validMoney(v.issued)&&v.issued>0,"Purchased gift credit cannot expire.");
}
export function activateFunds(s:FinanceState):FundConfig {return {enabled:true,activatedAt:new Date().toISOString(),excludedOrders:s.sales.flatMap(x=>(x.orders||[]).map(o=>o.id)),excludedSales:s.sales.map(x=>x.id),excludedPayments:s.customerPayments.map(x=>x.id),excludedPurchases:s.purchases.map(x=>x.id),excludedExpenses:s.expenses.map(x=>x.id)};}
export function fundBalances(s:FinanceState, ops:OperationsState) {
  const financial=report(s,"1900-01-01",today()),costs=ledger(s).costs,f=ops.fund;
  let replenishment=0,operating=0,tax=0,shortfall=0;
  const shares=new Map<string,{cost:number;net:number;tax:number;total:number;received:number}>();
  const apply=(o:{cost:number;net:number;tax:number;total:number},received:number)=>{
    if(!o.total){shortfall+=o.cost;return;} const taxPart=Math.round(received*o.tax/o.total),netReceived=received-taxPart;
    const reserve=Math.round(netReceived*Math.min(o.cost,o.net)/Math.max(1,o.net));
    replenishment+=reserve;operating+=netReceived-reserve;tax+=taxPart;shortfall+=Math.round(received*Math.max(0,o.cost-o.net)/o.total);
  };
  if(f.enabled){
    for(const sale of s.sales){
      const orders=sale.orders||[],costByOrder=orders.map(()=>0);let residualCost=0;
      for(const c of costs.filter(c=>c.date===sale.date)){const weights=orders.map(o=>o.lines.filter(l=>l.productId===c.productId).reduce((n,l)=>n+l.qty,0)),residual=Math.max(0,c.qty-weights.reduce((n,q)=>n+q,0)),parts=distribute(c.cost,[...weights,residual]);parts.forEach((v,i)=>{if(i<orders.length)costByOrder[i]+=v;else residualCost+=v;});}
      orders.forEach((o,i)=>{const total=o.lines.reduce((n,l)=>n+l.amount,0),tax=o.lines.reduce((n,l)=>n+l.tax,0);shares.set(o.id,{cost:costByOrder[i],net:total-tax,tax,total,received:o.received+o.gift});});
      if(!f.excludedSales.includes(sale.id)){const total=sale.lines.reduce((n,l)=>n+l.amount,0)-orders.reduce((n,o)=>n+o.lines.reduce((m,l)=>m+l.amount,0),0),saleTax=sale.lines.reduce((n,l)=>n+(l.tax||0),0)-orders.reduce((n,o)=>n+o.lines.reduce((m,l)=>m+l.tax,0),0);if(total>0||residualCost>0)apply({cost:residualCost,net:total-saleTax,tax:saleTax,total},accounts.reduce((n,a)=>n+sale.payments[a],0)-orders.reduce((n,o)=>n+o.received,0));}
    }
    for(const p of s.customerPayments.filter(p=>!f.excludedPayments.includes(p.id)))for(const a of p.allocations){const share=shares.get(a.chargeId);if(share)share.received+=a.amount;}
    for(const [id,share]of shares)if(!f.excludedOrders.includes(id))apply(share,share.received);
    replenishment-=s.purchases.filter(p=>!f.excludedPurchases.includes(p.id)).reduce((n,p)=>n+p.total,0);
    operating-=s.expenses.filter(e=>!f.excludedExpenses.includes(e.id)).reduce((n,e)=>n+e.amount,0);
    for(const m of ops.fundMoves){if(m.from==="replenishment")replenishment-=m.amount;if(m.to==="replenishment")replenishment+=m.amount;if(m.from==="operating")operating-=m.amount;if(m.to==="operating")operating+=m.amount;if(m.from==="tax")tax-=m.amount;if(m.to==="tax")tax+=m.amount;}
  }
  const giftReserve=financial.giftLiability;
  const payrollDue=ops.runs.reduce((n,r)=>n+r.net,0)-ops.payouts.reduce((n,p)=>n+p.amount,0);
  return {replenishment,operating,tax,giftReserve,payrollDue,operatingAfterPayroll:operating-payrollDue,unallocated:financial.availableFunds-replenishment-operating-tax-giftReserve,shortfall,total:financial.availableFunds};
}
export function productionProjection(s:FinanceState,planned:Record<string,number>){const rows=planProduction(s,planned),feasible=rows.every(r=>r.shortage===0);let revenue=0,cost=0;for(const [id,qty]of Object.entries(planned)){const p=s.products.find(p=>p.id===id);ensure(p&&p.kind==="coffee","Choose a coffee product.");const stats=productStats(s,p);ensure(!qty||stats.ready&&stats.costKnown,"Record recipe and stock costs first.");revenue+=qty*stats.netPrice;cost+=qty*stats.cost;}return {rows,feasible,revenue,cost,profit:revenue-cost};}
export function calculatePayroll(employeeId:string,name:string,start:string,end:string,attendance:Attendance[],rates:PayRate[],additions:number,deductions:number,note:string,id:string,actor:string):PayRun {
  ensure(validDate(start)&&validDate(end)&&start<=end&&end<=today(),"Choose a completed payroll period.");ensure(validMoney(additions)&&validMoney(deductions)&&note.trim().length>0,"Enter valid adjustments and an approval note.");
  const shifts=attendance.filter(a=>a.employee_id===employeeId&&!a.voided&&manilaDate(a.clock_in)>=start&&manilaDate(a.clock_in)<=end);
  ensure(shifts.length>0&&shifts.every(a=>!!a.clock_out),"Complete or correct open attendance before approving payroll.");
  let basic=0,minutes=0;const snapshots=shifts.map(a=>{const date=manilaDate(a.clock_in),rate=rates.filter(r=>r.employeeId===employeeId&&r.effective<=date).sort((a,b)=>b.effective.localeCompare(a.effective))[0];ensure(rate,"Set an effective pay rate for every work date.");const worked=workedMinutes(a),regular=Math.min(worked,rate.standardMinutes);minutes+=regular;basic+=Math.round(rate.amount*regular/(rate.basis==="hourly"?60:rate.standardMinutes));return {id:a.id,clockIn:a.clock_in,clockOut:a.clock_out!,breakMinutes:a.break_minutes,minutes:regular,rate:structuredClone(rate)};});
  ensure(basic+additions>=deductions,"Deductions exceed approved pay.");return {id,employeeId,name,start,end,minutes,basic,additions,deductions,net:basic+additions-deductions,note,attendance:snapshots,approvedBy:actor,createdAt:new Date().toISOString()};
}
