import { authorize, fail, jsonBody, loadFinance } from "@/lib/server";
import { mutate } from "@/lib/finance";
import { canReadFinance } from "@/lib/permissions";
import { upgradeFinance } from "@/lib/model";
import { loadOperations } from "@/lib/operations-server";
import { fundBalances } from "@/lib/operations";
export async function GET(request: Request) {
  try {
    const { db, profile } = await authorize(request);
    const finance = canReadFinance(profile) ? await loadFinance(db) : null;
    const operations=finance?(await loadOperations(db)).state:null;const operationsAlerts=operations?operations.reports.filter(r=>r.alert&&!r.reviewedAt).length+operations.days.filter(d=>!d.closedAt&&d.openingCash!==d.expectedOpening).length:0;
    return Response.json({ profile, operationsAlerts,...finance }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return fail(e, 401); }
}
export async function POST(request: Request) {
  try {
    const { db, profile } = await authorize(request, true); const body = await jsonBody(request);
    if (typeof body.operationId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.operationId)) throw new Error("Invalid operation identifier.");
    const { data: previous } = await db.from("shop_finance_operations").select("revision").eq("id", body.operationId).maybeSingle();
    if (previous) return Response.json(await loadFinance(db));
    const current = await loadFinance(db);
    if(body.action?.collection==="restore")body.action.record=upgradeFinance(body.action.record);
    if (body.action?.collection === "sales" || body.action?.collection === "restore") {
      const old = current.state.sales.find(s => s.id === (body.action.deleteId || body.action.record?.id));
      const dates = [old?.date, body.action.record?.date].filter((d): d is string => typeof d === "string");
      let query = db.from("shop_pos_receipts").select("id").limit(1);
      if (body.action.collection !== "restore") query = query.in("date", dates);
      const receipts = await query; if (receipts.error) throw receipts.error;
      if (receipts.data.length) throw new Error("This day has POS receipts and its sales sheet is locked. Use POS receipts to review the recorded sales. Backup replacement is unavailable after POS sales.");
    }
    if (current.revision !== body.revision) return fail(new Error("Another session changed these records. Refresh the workspace and retry."), 409);
    const next = mutate(current.state, body.action), ops=await loadOperations(db),updated=structuredClone(ops.state);
    if(ops.state.fund.enabled){const before=fundBalances(current.state,ops.state),after=fundBalances(next,ops.state),keys=["replenishment","operating","tax","unallocated"] as const;const a=keys.map(k=>before[k]),b=keys.map(k=>after[k]);if(JSON.stringify(a)!==JSON.stringify(b))updated.fundRebalances.push({id:body.operationId,date:new Date().toISOString(),reason:`Finance ${body.action.collection} · ${profile.name}`,before:a,after:b});}
    const result = await db.rpc("shop_commit_finance_budget", { p_actor: profile.id, p_revision: current.revision,p_ops_revision:ops.revision, p_state: next,p_ops:updated, p_operation: body.operationId, p_action: body.action.collection });
    if (result.error) return fail(new Error(result.error.code === "40001" ? "Another session saved first. Refresh the workspace and retry." : result.error.message), 409);
    return Response.json({ state: next, revision: result.data });
  } catch (e) { return fail(e); }
}
