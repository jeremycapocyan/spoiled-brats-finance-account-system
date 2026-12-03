import { upgradeFinance, type FinanceState, type ParkedOrder } from "./model";
import { sampleState } from "./sample";
import { validateState } from "./finance";
import type { Receipt } from "./pos";
export const sampleFinanceKey="spoiled-brats-sample-v1", sampleDraftKey="spoiled-brats-sample-drafts-v1";
export function readSampleFinance(){const saved=localStorage.getItem(sampleFinanceKey);const s=saved?upgradeFinance(JSON.parse(saved)):sampleState();validateState(s);return s;}
export function writeSampleFinance(s:FinanceState){localStorage.setItem(sampleFinanceKey,JSON.stringify(s));window.dispatchEvent(new Event("sample-finance-updated"));}
export function readSampleDrafts():ParkedOrder[]{
  const saved=localStorage.getItem(sampleDraftKey);if(saved)return JSON.parse(saved);
  const s=readSampleFinance(),customer=s.customers.find(c=>!c.archived),p=s.products.find(p=>!p.archived);
  const drafts:ParkedOrder[]=customer&&p?[{id:crypto.randomUUID(),customerId:customer.id,lines:[{productId:p.id,qty:1}],quotedTotal:p.price,revision:1,active:true,updatedAt:new Date().toISOString(),actorName:"Sample cashier"}]:[];
  localStorage.setItem(sampleDraftKey,JSON.stringify(drafts));return drafts;
}
export function writeSampleDrafts(drafts:ParkedOrder[]){localStorage.setItem(sampleDraftKey,JSON.stringify(drafts));}
export function readSampleReceipts():Receipt[]{const saved=localStorage.getItem("spoiled-brats-sample-receipts-v1");if(saved)return JSON.parse(saved);const s=readSampleFinance(),c=s.charges.find(c=>c.id==="sample-credit"),p=s.products.find(p=>p.id==="latte");return c&&p?[{id:c.id,date:c.date,customerId:c.customerId,customerName:"Alex (sample)",credit:c.amount,total:p.price,lines:[{productId:p.id,name:p.name,size:p.size,qty:1,price:p.price,amount:p.price}],payments:{Cash:p.price-c.amount,GCash:0,Bank:0},actorName:"Sample cashier",sample:true}]:[];}
