import { randomBytes } from "node:crypto";
import { authorize, fail, jsonBody, serviceDb } from "@/lib/server";
import { rateKey, validPin, verifyPin } from "@/lib/pin";
import { validEmployeeCode } from "@/lib/employee-code";
import { loadOperations, sessionHash, staffCookie, staffSession, onDuty } from "@/lib/operations-server";
const cookie=(value:string,maxAge:number)=>`${staffCookie}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${process.env.NODE_ENV==="production"?"; Secure":""}`;
export async function GET(request:Request){try{const ctx=await staffSession(request);if(!ctx)return Response.json({employee:null},{headers:{"Cache-Control":"no-store"}});const {db,employee,access,attendance}=ctx;const ops=await loadOperations(db);const rows=await db.from("shop_attendance").select("*").eq("employee_id",employee.id).order("clock_in",{ascending:false}).limit(120);if(rows.error)throw rows.error;const runs=ops.state.runs.filter(r=>r.employeeId===employee.id);return Response.json({employee:{id:employee.id,name:employee.name,code:employee.code},access,attendance,rows:rows.data,runs,payouts:ops.state.payouts.filter(p=>runs.some(r=>r.id===p.runId)),onDuty:await onDuty(db)},{headers:{"Cache-Control":"no-store"}});}catch(e){return fail(e,401);}}
export async function POST(request:Request){try{const b=await jsonBody(request,4096),db=serviceDb();
 if(b.action==="lock"){const ctx=await staffSession(request);if(ctx){const r=await db.from("shop_staff_sessions").delete().eq("token_hash",ctx.tokenHash);if(r.error)throw r.error;}return Response.json({ok:true},{headers:{"Set-Cookie":cookie("",0),"Cache-Control":"no-store"}});}
 if(b.action==="clock_in"||b.action==="clock_out"){const ctx=(await staffSession(request,true))!;if(typeof b.nonce!=="string"||!/^[a-f0-9-]{36}$/i.test(b.nonce))throw new Error("Invalid attendance request.");const config=await db.from("shop_clock_config").select("qr").single();if(config.error)throw config.error;const pin=await db.from("shop_attendance_pins").select("version").eq("employee_id",ctx.employee.id).single();if(pin.error)throw pin.error;const r=await db.rpc("shop_punch",{p_employee:ctx.employee.id,p_action:b.action,p_nonce:b.nonce,p_qr:config.data.qr,p_version:pin.data.version});if(r.error)throw new Error(r.error.message);return Response.json(r.data,{headers:{"Cache-Control":"no-store"}});}
 if(b.action!=="unlock")throw new Error("Unknown employee action.");
 const secret=process.env.ATTENDANCE_RATE_LIMIT_SECRET;if(!secret||secret.length<32)throw new Error("PIN access is not configured. Contact the owner.");
 if(!validPin(b.pin)||!validEmployeeCode(b.code))throw new Error("Enter your four-digit employee code and six-digit PIN.");const code=b.code.trim().toUpperCase(),ip=request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()||"shared-unverified-network";
 const reservation=await db.rpc("shop_reserve_pin",{p_code:rateKey(secret,"code:"+code),p_ip:rateKey(secret,"ip:"+ip)});if(reservation.error)throw reservation.error;if(!reservation.data)return fail(new Error("Too many attempts. Wait 15 minutes."),429);
 const e=await db.from("shop_employees").select("id,user_id,active").eq("code",code).maybeSingle();const pin=e.data?await db.from("shop_attendance_pins").select("*").eq("employee_id",e.data.id).maybeSingle():{data:null};
 const correct=await verifyPin(b.pin,pin.data?.salt||"0".repeat(64),pin.data?.hash||"0".repeat(128));const p=e.data?.user_id?await db.from("shop_profiles").select("active").eq("id",e.data.user_id).maybeSingle():{data:null};
 if(!correct||!pin.data||!e.data?.active||!p.data?.active)return fail(new Error("Employee code or PIN is incorrect, or access is unavailable."),401);
 const token=randomBytes(32).toString("hex"),r=await db.from("shop_staff_sessions").insert({token_hash:sessionHash(token),employee_id:e.data.id,pin_version:pin.data.version,expires_at:new Date(Date.now()+8*3600000).toISOString()});if(r.error)throw r.error;
 await db.from("shop_pin_attempts").update({successful:true}).eq("id",reservation.data);
 return Response.json({ok:true},{headers:{"Set-Cookie":cookie(token,8*3600),"Cache-Control":"no-store"}});
 }catch(e){return fail(e);}}
