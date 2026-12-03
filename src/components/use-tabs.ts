"use client";
import { useEffect, useRef, useState } from "react";
import { browserDb } from "@/lib/supabase";
import { type CustomerPayment, type ParkedOrder, type ReceivableCharge, type Role } from "@/lib/model";
import { customerBalances } from "@/lib/receivables-ledger";
import { collectReceivable, openingReceivable, saveCustomer } from "@/lib/receivables";
import { readSampleFinance, writeSampleFinance, readSampleDrafts, writeSampleDrafts } from "@/lib/sample-storage";
export type TabData={customers:ReturnType<typeof customerBalances>;charges:ReceivableCharge[];customerPayments:CustomerPayment[];drafts:ParkedOrder[];revision:number;role:Role};
export async function tabApi(url:string,body?:unknown){const session=(await browserDb()?.auth.getSession())?.data.session;const r=await fetch(url,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",...(location.pathname.startsWith("/pos")?{"x-pos-context":"1"}:{}),...(session?{Authorization:`Bearer ${session.access_token}`}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"});const data=await r.json();if(!r.ok)throw new Error(data.error||"Request failed.");return data;}
export function useTabs(sample:boolean,enabled=true){
  const [data,setData]=useState<TabData>({customers:[],charges:[],customerPayments:[],drafts:[],revision:0,role:"employee"}),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const operation=useRef<{payload:string;id:string}|null>(null),working=useRef(false);
  async function reload(){if(!enabled)return; if(sample){const s=readSampleFinance();setData({customers:customerBalances(s),charges:s.charges,customerPayments:s.customerPayments,drafts:readSampleDrafts(),revision:0,role:"admin"});}else setData(await tabApi("/api/tabs"));}
  useEffect(()=>{if(enabled)reload().catch(e=>setError(e.message));else setData({customers:[],charges:[],customerPayments:[],drafts:[],revision:0,role:"employee"});},[sample,enabled]);
  async function action(input:Record<string,unknown>){
    if(working.current)throw new Error("Wait for the current save to finish.");working.current=true;setBusy(true);setError("");
    const payload=JSON.stringify(input);if(operation.current?.payload!==payload)operation.current={payload,id:crypto.randomUUID()};const id=operation.current.id;
    try{let result;
      if(sample){let s=readSampleFinance();const actor={id:"sample",name:"Sample cashier"};
        if(input.action==="customer"){s=saveCustomer(s,input.record as Parameters<typeof saveCustomer>[1]);result={customerId:(input.record as {id:string}).id};}
        else if(input.action==="opening"){const next=openingReceivable(s,String(input.customerId),Number(input.amount),String(input.date),String(input.reference),id,actor);s=next.state;result={charge:next.charge};}
        else if(input.action==="collection"){const next=collectReceivable(s,String(input.customerId),input.payments as CustomerPayment["payments"],String(input.note||""),id,actor);s=next.state;result={payment:next.payment};}
        else if(input.action==="park"||input.action==="cancel"){const drafts=readSampleDrafts(),index=drafts.findIndex(d=>d.customerId===input.customerId),old=drafts[index];if((old?.revision||0)!==input.draftRevision)throw new Error("Parked order changed. Refresh before saving.");const next:ParkedOrder={id:old?.id||crypto.randomUUID(),customerId:String(input.customerId),lines:input.action==="cancel"?[]:input.lines as ParkedOrder["lines"],quotedTotal:input.action==="cancel"?0:Number(input.quotedTotal),revision:(old?.revision||0)+1,active:input.action!=="cancel",updatedAt:new Date().toISOString(),actorName:actor.name};if(index<0)drafts.push(next);else drafts[index]=next;writeSampleDrafts(drafts);result={ok:true};}
        else throw new Error("Unknown tab action.");writeSampleFinance(s);
      }else result=await tabApi("/api/tabs",{...input,operationId:id});
      operation.current=null;try{await reload();}catch{setError("Saved successfully, but the updated list could not load. Refresh before making another change.");}return result;
    }catch(e){setError((e as Error).message);throw e;}finally{setBusy(false);working.current=false;}
  }
  return {data,reload,action,error,setError,busy};
}
