import { authorize, fail, jsonBody, loadFinance } from "@/lib/server";
import { canReadFinance, canSell } from "@/lib/permissions";
import { activeCustomer, collectReceivable, openingReceivable, saveCustomer } from "@/lib/receivables";
import { customerBalances } from "@/lib/receivables-ledger";
import { operationHash, operationId, parkedOrders, previousOperation } from "@/lib/tab-server";
import { catalog } from "@/lib/pos";
import { today, type Customer } from "@/lib/model";
import { authorizeTabs } from "@/lib/operations-server";

export async function GET(request:Request) {
  try {
    const {db,profile}=await authorizeTabs(request);if(!canSell(profile)&&!canReadFinance(profile))throw new Error("Customer ledger access is required.");
    const {state,revision}=await loadFinance(db);
    const customerId=new URL(request.url).searchParams.get("customerId"),orders=[];
    if(customerId){for(let offset=0;;offset+=1000){const {data,error}=await db.from("shop_pos_receipts").select("receipt").eq("receipt->>customerId",customerId).order("created_at").range(offset,offset+999);if(error)throw error;orders.push(...data.map(x=>x.receipt));if(data.length<1000)break;}}
    return Response.json({customers:customerBalances(state),charges:state.charges,customerPayments:state.customerPayments,drafts:await parkedOrders(db),orders,revision,role:profile.role},{headers:{"Cache-Control":"no-store"}});
  }catch(e){return fail(e,403);}
}
export async function POST(request:Request) {
  try {
    const {db,profile}=await authorizeTabs(request);if(!canSell(profile))throw new Error("Administrator or cashier access is required.");
    const b=await jsonBody(request,30000);operationId(b.operationId);
    const kind=["park","cancel"].includes(b.action)?"draft":b.action;
    const hash=operationHash(b);const previous=await previousOperation(db,b.operationId,profile.id,kind,hash);if(previous)return Response.json(previous);
    const current=await loadFinance(db);let next=current.state,result:Record<string,unknown>={ok:true};
    if(b.action==="customer") {
      operationId(b.record?.id);
      const old=current.state.customers.find(c=>c.id===b.record.id);
      if(profile.role!=="admin"&&((b.record.archived??false)!==(old?.archived??false)))throw new Error("Only administrators can archive or reactivate customers.");
      if(old&&b.revision!==current.revision)throw new Error("Customer records changed. Refresh before editing.");
      const c:Customer={id:b.record.id,name:String(b.record.name||"").trim(),phone:String(b.record.phone||"").trim(),note:String(b.record.note||"").trim(),archived:b.record.archived===true};
      next=saveCustomer(current.state,c);result={customerId:c.id};
    }else if(b.action==="opening") {
      if(profile.role!=="admin")throw new Error("Only administrators can enter opening receivables.");
      const value=openingReceivable(current.state,b.customerId,b.amount,b.date,b.reference,b.operationId,profile);next=value.state;result={charge:value.charge};
    }else if(b.action==="collection") {
      const value=collectReceivable(current.state,b.customerId,b.payments,b.note||"",b.operationId,profile);next=value.state;result={payment:value.payment};
    }else if(b.action==="park"||b.action==="cancel") {
      if(b.action==="park")activeCustomer(current.state,b.customerId);
      const lines=b.action==="cancel"?[]:b.lines;
      if(!Number.isSafeInteger(b.draftRevision)||b.draftRevision<0||!Array.isArray(lines)||lines.length>100||new Set(lines.map((l:{productId:string})=>l.productId)).size!==lines.length)throw new Error("Invalid parked order.");
      const menu=catalog(current.state);let quote=0;
      for(const l of lines){const p=menu.find(p=>p.id===l.productId);if(!p||!Number.isInteger(l.qty)||l.qty<1||l.qty>9999)throw new Error("Refresh the menu and check parked quantities.");quote+=p.price*l.qty;}
      if(b.action==="park"&&quote!==b.quotedTotal)throw new Error("Menu prices changed. Refresh before parking this order.");
      const saved=await db.rpc("shop_save_parked",{p_actor:profile.id,p_customer:b.customerId,p_revision:b.draftRevision,p_lines:lines,p_quote:quote,p_cancel:b.action==="cancel",p_operation:b.operationId,p_hash:hash});if(saved.error)throw new Error(saved.error.message);
      return Response.json(saved.data);
    }else throw new Error("Unknown customer tab action.");
    const committed=await db.rpc("shop_commit_customer",{p_actor:profile.id,p_revision:current.revision,p_state:next,p_operation:b.operationId,p_hash:hash,p_kind:kind,p_result:result});if(committed.error)throw new Error(committed.error.message);
    return Response.json(committed.data);
  }catch(e){return fail(e);}
}
