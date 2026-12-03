import { accounts, type Attendance, type Employee, type FinanceState, type Profile, today } from "./model";
import { ledger, report, validDate, validateState } from "./finance";
import { activateFunds, calculatePayroll, ensure, fundBalances, validMoney, validateVoucher, type OperationsState, type PayRate, type ShiftReport, type Voucher, type FundName } from "./operations";
import type { Receipt } from "./pos";
export type ActionContext={actor:Profile;employees:Employee[];attendance:Attendance[];receipts:Receipt[];revision:number;employeeId?:string;canTransact?:boolean;canExpense?:boolean};
export function applyOperation(state:FinanceState,operations:OperationsState,b:Record<string,any>,ctx:ActionContext){
 const s=structuredClone(state),ops=structuredClone(operations),id=String(b.operationId),date=today(),stamp=new Date().toISOString(),admin=ctx.actor.role==="admin";let result:Record<string,unknown>={ok:true};
 const staff=ctx.employees.find(e=>e.id===ctx.employeeId&&e.active),openShift=staff&&ctx.attendance.find(a=>a.employee_id===staff.id&&!a.voided&&!a.clock_out),actorName=staff?.name||ctx.actor.name;
 const activeDay=ops.days.find(d=>!d.closedAt);
 const requireAdmin=()=>ensure(admin,"Administrator access required.");
 const requirePos=(expense=false)=>ensure(staff&&openShift&&(expense?ctx.canExpense:ctx.canTransact),"Unlock an authorized employee session and Time In first.");
 switch(b.action){
 case "tax": requireAdmin();ensure(["vat","non-vat","unconfirmed"].includes(b.taxStatus),"Choose a valid VAT status.");s.settings.taxStatus=b.taxStatus;break;
 case "voucher":{
   requireAdmin();const r=b.record;ensure(r&&r.kind==="promo","Use gift issuance to create paid gift credit.");const old=ops.vouchers.find(v=>v.id===r.id);
   if(old){ensure(old.kind==="promo","Only promotional vouchers can be deactivated. Paid gift balances remain redeemable.");ensure(typeof r.active==="boolean","Choose voucher status.");old.active=r.active;break;}
   const v:Voucher={id,code:String(r.code||"").trim().toUpperCase(),kind:"promo",active:true,mode:r.mode,value:r.value,products:r.products||[],start:r.start,end:r.end||"",limit:r.limit||0,used:0,balance:0,issued:0};validateVoucher(v,s);ensure(!ops.vouchers.some(x=>x.code===v.code),"Voucher code already exists.");ops.vouchers.push(v);result={voucher:v};break;
 }
 case "gift-issue":{
   if(!admin)requirePos();ensure(b.payments&&accounts.every(a=>validMoney(b.payments[a])),"Enter valid gift-credit payment amounts.");const amount=accounts.reduce((n,a)=>n+b.payments[a],0);ensure(amount>0,"Record payment before issuing gift credit.");
   const v:Voucher={id,code:String(b.code||"").trim().toUpperCase(),kind:"gift",active:true,mode:"fixed",value:amount,products:[],start:date,end:"",limit:0,used:0,balance:amount,issued:amount};validateVoucher(v,s);ensure(!ops.vouchers.some(x=>x.code===v.code),"Voucher code already exists.");ops.vouchers.push(v);s.giftIssues.push({id,date,voucherId:id,amount,payments:b.payments,actorName});result={voucher:v};break;
 }
 case "fund-activate":requireAdmin();ensure(!ops.fund.enabled,"Fund allocation is already active.");ops.fund=activateFunds(s);break;
 case "fund-move":{
   requireAdmin();ensure(ops.fund.enabled,"Activate fund allocation first.");const names:FundName[]=["replenishment","operating","unallocated","tax"];ensure(names.includes(b.from)&&names.includes(b.to)&&b.from!==b.to&&validMoney(b.amount)&&b.amount>0&&typeof b.reason==="string"&&b.reason.trim().length>0&&b.reason.length<=500,"Complete the budget transfer and reason.");const funds=fundBalances(s,ops);ensure(funds[b.from as FundName]>=b.amount,"The source budget has insufficient money. Record funding or review allocations first.");ops.fundMoves.push({id,date,from:b.from,to:b.to,amount:b.amount,reason:b.reason.trim(),actorName});break;
 }
 case "rate":{
   requireAdmin();const r=b.record;ensure(r&&ctx.employees.some(e=>e.id===r.employeeId)&&validDate(r.effective)&&["hourly","daily"].includes(r.basis)&&validMoney(r.amount)&&r.amount>0&&Number.isInteger(r.standardMinutes)&&r.standardMinutes>0&&r.standardMinutes<=1440,"Complete the employee's pay basis, amount, effective date and standard paid hours.");ensure(!ops.rates.some(v=>v.employeeId===r.employeeId&&v.effective===r.effective),"A rate already exists for that date. Add a new effective date.");ops.rates.push({id,employeeId:r.employeeId,effective:r.effective,basis:r.basis,amount:r.amount,standardMinutes:r.standardMinutes} as PayRate);break;
 }
 case "payroll":{
   requireAdmin();ensure(b.reviewed===true,"Review attendance, premiums and deductions before approving payroll.");const e=ctx.employees.find(e=>e.id===b.employeeId);ensure(e,"Choose an employee.");ensure(!ops.runs.some(r=>r.employeeId===e.id&&r.start<=b.end&&r.end>=b.start),"This employee already has an approved payroll covering these dates.");const run=calculatePayroll(e.id,e.name,b.start,b.end,ctx.attendance,ops.rates,b.additions||0,b.deductions||0,String(b.note||""),id,ctx.actor.name);ops.runs.push(run);result={run};break;
 }
 case "payroll-payment":{
   requireAdmin();const run=ops.runs.find(r=>r.id===b.runId);ensure(run&&accounts.includes(b.account)&&validMoney(b.amount)&&b.amount>0,"Choose payroll, amount and payment account.");const paid=ops.payouts.filter(p=>p.runId===run.id).reduce((n,p)=>n+p.amount,0);ensure(b.amount<=run.net-paid,"Payment exceeds outstanding payroll.");ops.payouts.push({id,runId:run.id,date,amount:b.amount,account:b.account,actorName});s.expenses.push({id,date,category:"Wages",description:`Payroll · ${run.name} · ${run.start} to ${run.end}`,amount:b.amount,account:b.account,reference:"PAYROLL:"+id});break;
 }
 case "day-open":{
   requirePos();ensure(!activeDay&&!ops.days.some(d=>d.date===date),"The business day is already open or closed for today.");ensure(validMoney(b.cash),"Enter the counted opening cash.");const expected=report(s,date,date).balances.Cash,initial=!ops.days.length&&!s.cash.some(c=>c.account==="Cash"||c.destination==="Cash"&&c.kind==="transfer")&&!s.sales.some(x=>x.payments.Cash)&&!s.customerPayments.some(x=>x.payments.Cash)&&!s.giftIssues.some(x=>x.payments.Cash)&&!s.expenses.some(x=>x.account==="Cash")&&!s.purchases.some(x=>x.account==="Cash");
   ensure(initial||b.cash===expected||typeof b.note==="string"&&b.note.trim().length>0,"Explain the opening cash difference. Counts do not create money.");
   if(initial&&b.cash>0)s.cash.push({id,date,kind:"opening",account:"Cash",destination:"Cash",amount:b.cash,note:`Initial drawer float · ${actorName}`});
   ops.days.push({id,date,openedAt:stamp,openedBy:actorName,openingCash:b.cash,expectedOpening:initial?b.cash:expected,openingReason:String(b.note||""),closedAt:null,closedBy:null});break;
 }
 case "pos-expense":{
   requirePos(true);ensure(activeDay&&activeDay.date===date,"Open today's business day before recording POS expenses.");ensure(validMoney(b.amount)&&b.amount>0&&accounts.includes(b.account)&&s.settings.categories.includes(b.category)&&b.category!=="Wages"&&typeof b.description==="string"&&b.description.trim().length>0&&b.description.length<=300,"Complete the operating expense. Stock purchases and payroll use their dedicated workflows.");s.expenses.push({id,date,category:b.category,description:b.description.trim()+` · reported by ${actorName}`,amount:b.amount,account:b.account,reference:`POS:${id}`+(b.reference?` · ${String(b.reference).slice(0,80)}`:"")});break;
 }
 case "handover":case "day-close":{
   requirePos();ensure(activeDay,"No shared business day is open.");ensure(validMoney(b.cash),"Enter counted drawer cash.");const r=report(s,activeDay.date,activeDay.date),stock=ledger(s).stock;ensure(b.counts&&typeof b.counts==="object"&&!Array.isArray(b.counts),"Enter stock counts or mark items as uncounted.");
   const counts=s.items.map(i=>{const raw=b.counts[i.id],counted=raw===undefined||raw===null||raw===""?null:Number(raw);ensure(counted===null||Number.isFinite(counted)&&counted>=0&&counted<=1e12&&(i.unit!=="pc"||Number.isInteger(counted)),"Enter valid non-negative physical stock counts.");const variance=counted===null?null:Math.round((counted-stock[i.id].qty)*1e6)/1e6;return {itemId:i.id,name:i.name,unit:i.unit,expected:stock[i.id].qty,counted,variance};});
   const expectedCash=report(s,today(),today()).balances.Cash;const cashVariance=b.cash-expectedCash,alert=activeDay.openingCash!==activeDay.expectedOpening||!!cashVariance||counts.some(c=>c.variance===null||Math.abs(c.variance)>1e-6);ensure(!alert||typeof b.note==="string"&&b.note.trim().length>0,"Explain cash/stock differences or missing counts before submitting.");
   const receipts=ctx.receipts.filter(x=>x.date===activeDay.date);const snapshot:ShiftReport={id,dayId:activeDay.id,date:activeDay.date,createdAt:stamp,reporterId:staff!.id,reporter:actorName,kind:b.action==="day-close"?"close":"handover",financeRevision:ctx.revision,cashExpected:expectedCash,cashCounted:b.cash,cashVariance,note:(String(b.note||"")+(activeDay.openingCash!==activeDay.expectedOpening?` | Opening cash difference: ${activeDay.openingCash-activeDay.expectedOpening} centavos. ${activeDay.openingReason}`:"")).slice(0,1500),stock:counts,sales:r.revenue,receipts:receipts.length,collections:r.collections,credit:r.creditSales,expenses:r.expenses,discounts:receipts.reduce((n,x)=>n+(x.discount?.discount||0),0),giftIssued:r.giftIssued,giftRedeemed:r.giftRedeemed,alert};const staffSales=new Map<string,{cashier:string;barista:string;orders:number;sales:number}>();for(const receipt of receipts){const cashier=receipt.actorName||"Historical / not recorded",barista=receipt.baristaName||"Historical / not recorded",key=(receipt.cashierId||cashier)+":"+(receipt.baristaId||barista),entry=staffSales.get(key)||{cashier,barista,orders:0,sales:0};entry.orders++;entry.sales+=receipt.total-(receipt.discount?.tax||0);staffSales.set(key,entry);}snapshot.staffSales=[...staffSales.values()];ops.reports.push(snapshot);if(b.action==="day-close"){activeDay.closedAt=stamp;activeDay.closedBy=actorName;}result={report:snapshot};break;
 }
 case "report-review":{requireAdmin();const r=ops.reports.find(r=>r.id===b.reportId);ensure(r,"Report not found.");r.reviewedBy=ctx.actor.name;r.reviewedAt=stamp;break;}
 default:throw new Error("Unknown operation.");
 }
 validateState(s);ledger(s);return {state:s,operations:ops,result};
}
