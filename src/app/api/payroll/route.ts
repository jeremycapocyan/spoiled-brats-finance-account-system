import { authorize,fail } from "@/lib/server";
import { loadOperations } from "@/lib/operations-server";
export async function GET(request:Request){try{const {db,profile}=await authorize(request),e=await db.from("shop_employees").select("id").eq("user_id",profile.id).maybeSingle();if(e.error)throw e.error;const ops=(await loadOperations(db)).state,runs=ops.runs.filter(r=>r.employeeId===e.data?.id);return Response.json({runs,payouts:ops.payouts.filter(p=>runs.some(r=>r.id===p.runId))},{headers:{"Cache-Control":"no-store"}});}catch(e){return fail(e,403);}}
