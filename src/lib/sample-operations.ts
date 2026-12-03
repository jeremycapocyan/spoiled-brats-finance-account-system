import { type Attendance, type Employee, today, uid } from "./model";
import { emptyOperations, type OperationsState } from "./operations";
const key="spoiled-brats-sample-operations-v1";
export function readSampleOperations():OperationsState {try{const saved=localStorage.getItem(key);if(saved)return JSON.parse(saved);}catch{}const s=emptyOperations();s.vouchers.push({id:"sample-promo",code:"COFFEE10",kind:"promo",active:true,mode:"percent",value:10,products:[],start:"2020-01-01",end:"",limit:0,used:0,balance:0,issued:0});return s;}
export function writeSampleOperations(s:OperationsState){localStorage.setItem(key,JSON.stringify(s));}
export function samplePeople():{employees:Employee[];attendance:Attendance[]}{
 try{const saved=localStorage.getItem("spoiled-brats-sample-team-v1");if(saved){const p=JSON.parse(saved);if(p.employees?.length)return p;}}catch{}
 const date=today(),employees:Employee[]=[{id:"b2a3cd01-89ab-4cde-8abc-123456789001",name:"Alex (sample)",email:"alex@example.com",code:"SAMPLE0001",active:true,start_date:date.slice(0,7)+"-01",schedule_start:"08:00",schedule_end:"16:00",workdays:[1,2,3,4,5,6]},{id:"b2a3cd01-89ab-4cde-8abc-123456789002",name:"Sam (sample)",email:"sam@example.com",code:"SAMPLE0002",active:true,start_date:date.slice(0,7)+"-01",schedule_start:"10:00",schedule_end:"18:00",workdays:[1,2,3,4,5,6]}];
 const yesterday=new Date(date+"T12:00:00Z");yesterday.setUTCDate(yesterday.getUTCDate()-1);const d=yesterday.toISOString().slice(0,10),attendance:Attendance[]=employees.flatMap(e=>[{id:uid(),employee_id:e.id,clock_in:d+"T08:00:00+08:00",clock_out:d+"T16:00:00+08:00",break_minutes:0,reason:"Fictional sample",voided:false},{id:uid(),employee_id:e.id,clock_in:date+"T00:00:00+08:00",clock_out:null,break_minutes:0,reason:"Fictional sample",voided:false}]);
 localStorage.setItem("spoiled-brats-sample-team-v1",JSON.stringify({employees,attendance,schedules:employees.map(e=>({employee_id:e.id,effective:e.start_date,schedule_start:e.schedule_start,schedule_end:e.schedule_end,workdays:e.workdays})),qr:"b2a3cd01-89ab-4cde-8abc-123456789099"}));return {employees,attendance};
}
