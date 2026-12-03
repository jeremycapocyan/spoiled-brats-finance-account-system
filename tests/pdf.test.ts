import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { financialPdf, timesheetPdf, payrollPdf, closingPdf } from "../src/lib/pdf";
import { emptyOperations,calculatePayroll } from "../src/lib/operations";
import { applyOperation } from "../src/lib/operations-actions";
import { sampleState } from "../src/lib/sample";
import { emptyState, today, type Employee } from "../src/lib/model";
test("financial reports generate embedded-font multipage and empty PDFs", async () => {
  await mkdir("output/pdf",{recursive:true}); const s=sampleState();
  for(let i=0;i<80;i++) s.expenses.push({id:"pdf-"+i,date:today(),category:"Utilities",description:"Fictional expense for PDF pagination and wrapping, including peso amounts and a longer description "+i,amount:12345,account:"Cash",reference:""});
  const bytes=await financialPdf(s,s.purchases[0].date,today(),true); const doc=await PDFDocument.load(bytes); assert(doc.getPageCount()>=3); await writeFile("output/pdf/sample-financial-report.pdf",bytes);
  const blank=await financialPdf(emptyState(),today(),today()); assert((await PDFDocument.load(blank)).getPageCount()>=1); await writeFile("output/pdf/blank-financial-report.pdf",blank);
});
test("payslips and stock variance closing PDFs render complete management snapshots",async()=>{
 await mkdir("output/pdf",{recursive:true});const employee:Employee={id:"employee",name:"Sample Employee - María Santos",email:"example@example.com",code:"SAMPLE0001",active:true,start_date:"2020-01-01",schedule_start:"00:00",schedule_end:"08:00",workdays:[1,2,3,4,5]};
 const attendance=[{id:"a",employee_id:employee.id,clock_in:today()+"T00:00:00+08:00",clock_out:today()+"T08:00:00+08:00",break_minutes:60,reason:"",voided:false}];const run=calculatePayroll(employee.id,employee.name,today(),today(),attendance,[{id:"rate",employeeId:employee.id,effective:"2020-01-01",basis:"daily",amount:60000,standardMinutes:480}],10000,5000,"Reviewed attendance, additional holiday pay and deductions. This is fictional sample payroll.","run","Sample owner");const bytes=await payrollPdf(run,[{id:"payment",date:today(),runId:run.id,amount:20000,account:"Cash",actorName:"Sample owner"}],true);assert((await PDFDocument.load(bytes)).getPageCount()>=1);await writeFile("output/pdf/sample-payslip.pdf",bytes);
 const s=sampleState(),ops=emptyOperations();ops.days.push({id:"day",date:today(),openedAt:new Date().toISOString(),openedBy:"Alex",openingCash:100000,expectedOpening:100000,openingReason:"",closedAt:null,closedBy:null});const result=applyOperation(s,ops,{action:"day-close",operationId:"closing",cash:100000,counts:{},note:"Fictional closing: stock counts intentionally incomplete for owner review."},{actor:{id:"owner",name:"Sample owner",role:"admin",active:true},employees:[employee],attendance:[{...attendance[0],clock_out:null}],receipts:[],revision:5,employeeId:employee.id,canTransact:true,canExpense:true});const closing=await closingPdf(result.operations.reports[0],true);assert((await PDFDocument.load(closing)).getPageCount()>=1);await writeFile("output/pdf/sample-closing-report.pdf",closing);
});
test("timesheet PDFs handle overnight dates and 31-day pagination", async () => {
  const e:Employee={id:"e",name:"Sample Employee - María Santos",email:"example@example.com",code:"SAMPLE0001",active:true,start_date:"2026-10-01",schedule_start:"22:00",schedule_end:"06:00",workdays:[1,2,3,4,5,6]};
  const bytes=await timesheetPdf([e],[{id:"a",employee_id:"e",clock_in:"2026-10-02T22:00:00+08:00",clock_out:"2026-10-03T06:00:00+08:00",break_minutes:0,reason:"Example correction with original work date preserved.",voided:false}],[{employee_id:"e",effective:"2026-10-01",schedule_start:"22:00",schedule_end:"06:00",workdays:e.workdays}],"2026-10-01","2026-10-31",true);
  assert((await PDFDocument.load(bytes)).getPageCount()>=2); await mkdir("output/pdf",{recursive:true}); await writeFile("output/pdf/sample-timesheets.pdf",bytes);
});
