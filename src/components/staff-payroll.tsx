"use client";
import { useEffect,useState } from "react";
import { money } from "@/lib/model";
import type { PayRun,PayrollPayment } from "@/lib/operations";
import { operationsApi,downloadOperationPdf } from "./operations";
import { Card,Table } from "./ui";
export function PersonalPayroll(){const [data,setData]=useState<{runs:PayRun[];payouts:PayrollPayment[]}>({runs:[],payouts:[]}),[error,setError]=useState("");useEffect(()=>{operationsApi("/api/payroll").then(setData).catch(e=>setError(e.message));},[]);return <Card title="My payroll" detail="Your approved pay and recorded payments are private to your employee account.">{error&&<p className="notice error">{error}</p>}<Table headers={["Pay period","Approved net","Paid","Outstanding","Payslip"]}>{data.runs.map(r=>{const paid=data.payouts.filter(p=>p.runId===r.id).reduce((n,p)=>n+p.amount,0);return <tr key={r.id}><td>{r.start} to {r.end}</td><td>{money(r.net)}</td><td>{money(paid)}</td><td>{money(r.net-paid)}</td><td><button className="button compact" onClick={()=>downloadOperationPdf(false,"payroll",r.id).catch(e=>setError(e.message))}>PDF payslip</button></td></tr>;})}</Table>{!data.runs.length&&<p>No approved payroll yet.</p>}</Card>;}
