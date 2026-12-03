import "server-only";
import { createHash } from "node:crypto";
import { authorize, serviceDb, loadFinance } from "./server";
import type { Employee, Attendance, Profile } from "./model";
import type { OperationsState } from "./operations";
export const staffCookie="spoiled-staff";
export const sessionHash=(token:string)=>createHash("sha256").update(token).digest("hex");
export type StaffContext={db:ReturnType<typeof serviceDb>;profile:Profile;employee:Employee;attendance:Attendance|null;access:{can_transact:boolean;can_expense:boolean;public_name:string};tokenHash:string};
export async function loadOperations(db:ReturnType<typeof serviceDb>){const {data,error}=await db.from("shop_operations").select("state,revision").eq("id",true).single();if(error)throw new Error("Apply the shop operations migration before using this feature.");return {state:data.state as OperationsState,revision:Number(data.revision)};}
export async function staffSession(request:Request,required=false):Promise<StaffContext|null>{
 const token=request.headers.get("cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith(staffCookie+"="))?.slice(staffCookie.length+1);
 if(!token||!/^[a-f0-9]{64}$/.test(token)){if(required)throw new Error("Unlock POS with your employee code and PIN.");return null;}
 const db=serviceDb(),tokenHash=sessionHash(token);const {data:s,error}=await db.from("shop_staff_sessions").select("*").eq("token_hash",tokenHash).maybeSingle();if(error)throw error;
 if(!s||Date.parse(s.expires_at)<=Date.now()||Date.parse(s.last_seen)<=Date.now()-15*60000){if(required)throw new Error("Employee session locked. Enter your code and PIN again.");return null;}
 const {data:e}=await db.from("shop_employees").select("*").eq("id",s.employee_id).maybeSingle();
 const {data:pin}=await db.from("shop_attendance_pins").select("version").eq("employee_id",s.employee_id).maybeSingle();
 const {data:profile}=e?.user_id?await db.from("shop_profiles").select("*").eq("id",e.user_id).maybeSingle():{data:null};
 if(!e?.active||!profile?.active||pin?.version!==s.pin_version){if(required)throw new Error("Employee access was revoked. Contact the owner.");return null;}
 const [a,permission]=await Promise.all([db.from("shop_attendance").select("*").eq("employee_id",e.id).is("clock_out",null).eq("voided",false).maybeSingle(),db.from("shop_staff_access").select("can_transact,can_expense,public_name").eq("employee_id",e.id).maybeSingle()]);
 if(a.error||permission.error)throw new Error("Employee access could not be verified.");
 const update=await db.from("shop_staff_sessions").update({last_seen:new Date().toISOString()}).eq("token_hash",tokenHash);if(update.error)throw update.error;
 return {db,profile,employee:e,attendance:a.data,access:permission.data||{can_transact:false,can_expense:false,public_name:""},tokenHash};
}
export async function requireStaff(request:Request,permission:"transact"|"expense"="transact"){
 const ctx=(await staffSession(request,true))!;if(!ctx.attendance)throw new Error("Time In before handling POS transactions.");
 if(permission==="transact"?!ctx.access.can_transact:!ctx.access.can_expense)throw new Error("The owner has not assigned this POS permission.");return ctx;
}
export async function authorizeTabs(request:Request){const fromPos=request.headers.get("x-pos-context")==="1",staff=await staffSession(request,fromPos);if(staff&&fromPos){if(!staff.access.can_transact||!staff.attendance)throw new Error("POS permission and Time In are required for customer tabs.");return {...staff,profile:{...staff.profile,role:"cashier" as const}};}const signed=await authorize(request);if(signed.profile.role==="cashier"){if(!staff?.attendance||!staff.access.can_transact)throw new Error("Unlock your employee PIN and Time In for customer transactions.");return {...staff,profile:{...staff.profile,role:"cashier" as const}};}return signed;}
export async function onDuty(db:ReturnType<typeof serviceDb>){
 const {data,error}=await db.from("shop_attendance").select("id,employee_id,clock_in").is("clock_out",null).eq("voided",false);if(error)throw error;
 if(!data.length)return [];
 const employees=await db.from("shop_employees").select("id,name,active").in("id",data.map(a=>a.employee_id)).eq("active",true);if(employees.error)throw employees.error;
 const access=await db.from("shop_staff_access").select("employee_id,public_name");if(access.error)throw access.error;
 return employees.data.map(e=>({id:e.id,name:e.name,publicName:access.data.find(x=>x.employee_id===e.id)?.public_name||e.name.split(" ")[0].slice(0,80),attendanceId:data.find(a=>a.employee_id===e.id)!.id}));
}
export async function businessContext(db:ReturnType<typeof serviceDb>){const [finance,ops]=await Promise.all([loadFinance(db),loadOperations(db)]);return {finance,ops};}
