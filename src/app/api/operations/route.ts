import { authorize, fail, jsonBody } from "@/lib/server";
import { businessContext, loadOperations, onDuty, requireStaff, staffSession } from "@/lib/operations-server";
import { applyOperation, type ActionContext } from "@/lib/operations-actions";
import { fundBalances, quoteOrder } from "@/lib/operations";
import { operationHash, operationId, previousOperation } from "@/lib/tab-server";
import { ledger } from "@/lib/finance";
import { today } from "@/lib/model";
async function employeesAndAttendance(db:Awaited<ReturnType<typeof authorize>>["db"]){const employees=await db.from("shop_employees").select("*").order("name");if(employees.error)throw employees.error;const attendance=[];for(let offset=0;;offset+=1000){const r=await db.from("shop_attendance").select("*").order("clock_in").range(offset,offset+999);if(r.error)throw r.error;attendance.push(...r.data);if(r.data.length<1000)break;}return {employees:employees.data,attendance};}
export async function GET(request:Request){try{
 const pos=new URL(request.url).searchParams.get("pos")==="1",staff=pos?await staffSession(request,true):null,{db,profile}=staff||await authorize(request);if(pos&&(!staff?.attendance||!staff.access.can_transact&&!staff.access.can_expense))throw new Error("Time In and assigned POS access are required.");if(!pos&&!["admin","viewer"].includes(profile.role))throw new Error("Finance access required.");
 const {finance,ops}=await businessContext(db),balance=fundBalances(finance.state,ops.state),stock=ledger(finance.state).stock;
 const people=profile.role==="admin"&&!pos?await employeesAndAttendance(db):{employees:[],attendance:[]};
 const access=profile.role==="admin"&&!pos?await db.from("shop_staff_access").select("*"):{data:[],error:null};if(access.error)throw access.error;
 const redacted={...ops.state,vouchers:ops.state.vouchers.filter(v=>v.kind==="promo"),rates:[],runs:[],payouts:[]};
 return Response.json({operations:profile.role==="admin"&&!pos?ops.state:redacted,funds:pos?undefined:balance,revision:finance.revision,opsRevision:ops.revision,profile,...people,access:access.data,stock:finance.state.items.map(i=>({id:i.id,name:i.name,unit:i.unit,qty:stock[i.id].qty})),categories:finance.state.settings.categories,products:finance.state.products.filter(p=>!p.archived).map(p=>({id:p.id,name:p.name,size:p.size})),taxStatus:finance.state.settings.taxStatus||"unconfirmed",onDuty:await onDuty(db),expectedCash:pos?(await import("@/lib/finance")).report(finance.state,today(),today()).balances.Cash:undefined},{headers:{"Cache-Control":"no-store"}});
 }catch(e){return fail(e,403);}}
export async function POST(request:Request){try{
 const b=await jsonBody(request,40000);
 if(b.pos&&! ["quote","gift-issue","day-open","handover","day-close","pos-expense"].includes(b.action))throw new Error("This action requires administrator email sign-in in the tracker.");
 if(b.action==="quote"){const {db}=await requireStaff(request);const {finance,ops}=await businessContext(db),quote=quoteOrder(finance.state,b.lines,b.discount,ops.state.vouchers);const gift=ops.state.vouchers.find(v=>v.kind==="gift"&&v.active&&v.code===String(b.giftCode||"").trim().toUpperCase());return Response.json({quote,giftBalance:gift?.balance||0},{headers:{"Cache-Control":"no-store"}});}
 const staff=b.pos?await requireStaff(request,b.action==="pos-expense"?"expense":"transact"):null,{db,profile}=staff||await authorize(request,true);operationId(b.operationId);const hash=operationHash(b),prior=await previousOperation(db,b.operationId,profile.id,b.action,hash);if(prior)return Response.json(prior);
 const {finance,ops}=await businessContext(db);const people=["rate","payroll"].includes(b.action)?await employeesAndAttendance(db):{employees:staff?[staff.employee]:[],attendance:staff?.attendance?[staff.attendance]:[]};
 const receipts=[];if(["handover","day-close"].includes(b.action)){const day=ops.state.days.find(d=>!d.closedAt);if(day)for(let offset=0;;offset+=1000){const r=await db.from("shop_pos_receipts").select("receipt").eq("date",day.date).order("created_at").range(offset,offset+999);if(r.error)throw r.error;receipts.push(...r.data.map(x=>x.receipt));if(r.data.length<1000)break;}}
 const ctx:ActionContext={actor:profile,...people,receipts,revision:finance.revision,employeeId:staff?.employee.id,canTransact:staff?.access.can_transact,canExpense:staff?.access.can_expense};
 const next=applyOperation(finance.state,ops.state,b,ctx);
 const saved=await db.rpc("shop_commit_business",{p_actor:profile.id,p_revision:finance.revision,p_ops_revision:ops.revision,p_state:next.state,p_ops:next.operations,p_operation:b.operationId,p_hash:hash,p_kind:b.action,p_result:next.result,p_staff_token:staff?.tokenHash||null});if(saved.error)throw new Error(saved.error.code==="40001"?"Records changed. Refresh and retry the same operation.":saved.error.message);return Response.json(saved.data,{headers:{"Cache-Control":"no-store"}});
 }catch(e){return fail(e);}}
