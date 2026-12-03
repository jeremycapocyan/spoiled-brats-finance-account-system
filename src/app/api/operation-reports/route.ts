import { authorize, fail, jsonBody } from "@/lib/server";
import { loadOperations, staffSession } from "@/lib/operations-server";
import { closingPdf, payrollPdf } from "@/lib/pdf";
import type { OperationsState } from "@/lib/operations";
export const runtime="nodejs";
export async function POST(request:Request){try{
 const b=await jsonBody(request,2_000_000);let ops:OperationsState,employeeId:string|undefined,admin=false;
 if(b.sample===true){ops=b.operations;if(!ops||!Array.isArray(ops.runs)||ops.runs.length>200||!Array.isArray(ops.payouts)||ops.payouts.length>1000||!Array.isArray(ops.reports)||ops.reports.length>200)throw new Error("Invalid sample report.");admin=true;}
 else{const staff=b.personal||!request.headers.has("authorization")?await staffSession(request,true):null;const {db,profile}=staff||await authorize(request);ops=(await loadOperations(db)).state;admin=!staff&&!b.personal&&profile.role==="admin";employeeId=staff?.employee.id;if(!admin&&!employeeId){const e=await db.from("shop_employees").select("id").eq("user_id",profile.id).maybeSingle();employeeId=e.data?.id;}if(b.kind==="closing"&&!admin&&profile.role!=="viewer"&&!staff?.access.can_transact)throw new Error("Closing report access required.");}
 let bytes:Uint8Array;if(b.kind==="payroll"){const run=ops.runs.find(r=>r.id===b.id);if(!run||!admin&&run.employeeId!==employeeId)throw new Error("This payroll record is unavailable.");bytes=await payrollPdf(run,ops.payouts,b.sample===true);}else if(b.kind==="closing"){const r=ops.reports.find(r=>r.id===b.id);if(!r)throw new Error("Report unavailable.");bytes=await closingPdf(r,b.sample===true);}else throw new Error("Choose a report.");
 return new Response(Buffer.from(bytes),{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="${b.sample?"sample-":""}${b.kind}-report.pdf"`,"Cache-Control":"no-store"}});
 }catch(e){return fail(e,403);}}
