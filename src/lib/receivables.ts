import { accounts, today, type Customer, type CustomerPayment, type FinanceState, type Profile, type ReceivableCharge, type Account } from "./model";
import { ledger, validDate, validateState } from "./finance";
import { customerBalances } from "./receivables-ledger";

export function paymentTotal(payments: Record<Account,number>) {
  if (!payments || accounts.some(a=>!Number.isSafeInteger(payments[a])||payments[a]<0||payments[a]>1e12)) throw new Error("Enter valid Cash, GCash and Bank payments.");
  return accounts.reduce((n,a)=>n+payments[a],0);
}
export function activeCustomer(s:FinanceState,id:string) {
  const customer=s.customers.find(c=>c.id===id);
  if(!customer || customer.archived) throw new Error("Choose an active customer.");
  return customer;
}
export function saveCustomer(s:FinanceState, record:Customer) {
  const next=structuredClone(s),index=next.customers.findIndex(c=>c.id===record.id);
  if(index<0)next.customers.push(record);else next.customers[index]=record;
  validateState(next);return next;
}
export function openingReceivable(s:FinanceState,customerId:string,amount:number,date:string,reference:string,id:string,actor:Pick<Profile,"id"|"name">) {
  activeCustomer(s,customerId);
  if(!validDate(date)||date>today()||!Number.isSafeInteger(amount)||amount<=0)throw new Error("Enter an opening debt, date and reference.");
  const next=structuredClone(s);
  const charge:ReceivableCharge={id,customerId,date,amount,kind:"opening",saleId:"",reference,actorId:actor.id,actorName:actor.name,createdAt:new Date().toISOString()};
  next.charges.push(charge);validateState(next);return {state:next,charge};
}
export function collectReceivable(s:FinanceState,customerId:string,payments:Record<Account,number>,note:string,id:string,actor:Pick<Profile,"id"|"name">,date=today()) {
  // Archived customers may repay existing debt, but cannot receive new credit.
  if(!s.customers.some(c=>c.id===customerId))throw new Error("Customer not found.");
  if(date!==today())throw new Error("Collections use today's Manila business date.");
  const total=paymentTotal(payments),balance=customerBalances(s,date).find(c=>c.id===customerId)!.balance;
  if(total<=0||total>balance)throw new Error("Payment must be greater than zero and cannot exceed the customer's balance.");
  const prior=new Map<string,number>();for(const p of s.customerPayments)for(const a of p.allocations)prior.set(a.chargeId,(prior.get(a.chargeId)||0)+a.amount);
  const charges=s.charges.filter(c=>c.customerId===customerId&&c.date<=date).sort((a,b)=>a.date.localeCompare(b.date)||(Date.parse(a.createdAt)-Date.parse(b.createdAt))||a.id.localeCompare(b.id));
  let remaining=total;const allocations:CustomerPayment["allocations"]=[];
  for(const c of charges){const amount=Math.min(remaining,c.amount-(prior.get(c.id)||0));if(amount>0){allocations.push({chargeId:c.id,amount});remaining-=amount;}}
  const payment:CustomerPayment={id,customerId,date,payments,allocations,note,actorId:actor.id,actorName:actor.name,createdAt:new Date().toISOString()};
  const next=structuredClone(s);next.customerPayments.push(payment);validateState(next);ledger(next);return {state:next,payment};
}
