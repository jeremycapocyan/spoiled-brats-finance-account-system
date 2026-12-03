import { authorize, fail, jsonBody, loadFinance } from "@/lib/server";
import { canSell } from "@/lib/permissions";
import { catalog, checkout } from "@/lib/pos";
import { operationHash, operationId, previousOperation } from "@/lib/tab-server";
import { today } from "@/lib/model";
import { staffSession, requireStaff, businessContext, onDuty } from "@/lib/operations-server";
export async function GET(request: Request) {
  try {
    const staff=await staffSession(request);const {db,profile}=staff||await authorize(request); if(!canSell(profile)&&!staff?.access.can_transact) throw new Error("Administrator or assigned POS access is required.");
    const {state}=await loadFinance(db);
    const receipts=await db.from("shop_pos_receipts").select("receipt").eq("actor",profile.id).order("created_at",{ascending:false}).limit(20); if(receipts.error) throw receipts.error;
    return Response.json({profile,name:state.settings.name,products:catalog(state),receipts:receipts.data.map(r=>r.receipt)},{headers:{"Cache-Control":"no-store"}});
  }catch(e){return fail(e,403);}
}
export async function POST(request: Request) {
  try {
    const ctx=await requireStaff(request);const {db,profile}=ctx;
    const b=await jsonBody(request,20000);
    if(b.cashierId!==ctx.employee.id)throw new Error("The active employee changed. Refresh staff, review the order and confirm again.");
    operationId(b.operationId);const hash=operationHash(b);
    const prior=await previousOperation(db,b.operationId,profile.id,"checkout",hash);if(prior)return Response.json(prior);
    const previous=await db.from("shop_pos_receipts").select("receipt,actor").eq("id",b.operationId).maybeSingle(); if(previous.error) throw previous.error;
    if(previous.data) {if(previous.data.actor!==profile.id) throw new Error("Receipt belongs to another cashier."); return Response.json({receipt:previous.data.receipt});}
    const {finance:current,ops}=await businessContext(db),day=ops.state.days.find(d=>!d.closedAt&&d.date===today());if(!day)throw new Error("Open today's business day before recording sales.");
    const barista=(await onDuty(db)).find(e=>e.id===b.baristaId);if(!barista)throw new Error("Choose a barista currently on duty.");
    const next=checkout(current.state,b.lines,b.payments,b.operationId,today(),{customerId:b.customerId,allowCredit:b.allowCredit===true,actorId:profile.id,actorName:ctx.employee.name,discount:b.discount,vouchers:ops.state.vouchers,giftCode:b.giftCode,giftAmount:b.giftAmount,cashierId:ctx.employee.id,baristaId:barista.id,baristaName:barista.publicName,attendanceId:ctx.attendance!.id,dayId:day.id});
    if(next.receipt.total!==b.quotedTotal)throw new Error("Menu prices changed. Refresh and review the total before serving this order.");
    const updated=structuredClone(ops.state);if(next.receipt.discount?.code){const v=updated.vouchers.find(v=>v.code===next.receipt.discount!.code)!;v.used++;}if(next.receipt.gift){const v=updated.vouchers.find(v=>v.code===next.receipt.giftCode)!;v.balance-=next.receipt.gift;v.used++;}
    const result=await db.rpc("shop_commit_business",{p_actor:profile.id,p_revision:current.revision,p_ops_revision:ops.revision,p_state:next.state,p_ops:updated,p_operation:b.operationId,p_hash:hash,p_kind:"checkout",p_result:{receipt:next.receipt},p_staff_token:ctx.tokenHash,p_draft_customer:b.draftCustomer||null,p_draft_revision:b.draftRevision??null});
    if(result.error) throw new Error(result.error.code==="40001"?"Stock or records changed. Refresh the menu and retry payment once.":result.error.message);
    return Response.json(result.data);
  }catch(e){return fail(e);}
}
