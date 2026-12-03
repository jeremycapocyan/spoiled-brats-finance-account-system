import "server-only";
import { createHash } from "node:crypto";
import type { serviceDb } from "./server";
export function operationHash(payload:unknown) { return createHash("sha256").update(JSON.stringify(payload)).digest("hex"); }
export function operationId(id:unknown):asserts id is string {
  if(typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))throw new Error("Invalid operation identifier.");
}
export async function previousOperation(db:ReturnType<typeof serviceDb>,id:string,actor:string,kind:string,hash:string) {
  const {data,error}=await db.from("shop_customer_operations").select("actor,kind,payload_hash,result").eq("id",id).maybeSingle();if(error)throw error;
  if(data&&(data.actor!==actor||data.kind!==kind||data.payload_hash!==hash))throw new Error("Operation identifier already used for a different request.");
  return data?.result;
}
export async function parkedOrders(db:ReturnType<typeof serviceDb>) {
  const all=[];for(let offset=0;;offset+=1000){const {data,error}=await db.from("shop_parked_orders").select("*").order("customer_id").range(offset,offset+999);if(error)throw error;all.push(...data);if(data.length<1000)break;}
  return all.map(r=>({id:r.id,customerId:r.customer_id,revision:Number(r.revision),active:r.active,lines:r.lines,quotedTotal:Number(r.quoted_total),updatedAt:r.updated_at,actorName:r.actor_name}));
}
