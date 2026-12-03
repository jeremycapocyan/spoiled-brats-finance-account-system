import {test} from "node:test";
import assert from "node:assert/strict";
import {emptyState,today,upgradeFinance,type FinanceState} from "../src/lib/model";
import {checkout,sanitizeDisplay} from "../src/lib/pos";
import {collectReceivable,openingReceivable,saveCustomer} from "../src/lib/receivables";
import {customerBalances,accountMovements} from "../src/lib/receivables-ledger";
import {ledger,mutate,report,validateState} from "../src/lib/finance";
const actor={id:"cashier",name:"Alex Cashier"},d=today();
const prior=new Date(Date.parse(d)-86400000).toISOString().slice(0,10);
function fixture(){const s=emptyState();s.customers=[{id:"person",name:"Customer",phone:"",note:"",archived:false},{id:"other",name:"Customer",phone:"123",note:"Another person",archived:false}];s.items=[{id:"water",name:"Water",kind:"packaged",unit:"pc",packQty:1,dailyTarget:1,leadDays:0,safetyDays:0}];s.products=[{id:"bottle",name:"Example product",size:"1 pc",kind:"packaged",stockId:"water",price:50000,targetMargin:50,archived:false}];s.adjustments=[{id:"opening",date:prior,itemId:"water",qty:10,value:100000,kind:"opening",reason:"Opening stock"}];return s;}
test("500 sale, 200 GCash and 300 tab, then 100 Cash + 200 GCash: no duplicated income or stock",()=>{
 const before=fixture(),sold=checkout(before,[{productId:"bottle",qty:1}],{Cash:0,GCash:20000,Bank:0},crypto.randomUUID(),d,{customerId:"person",allowCredit:true,actorId:actor.id,actorName:actor.name});
 const r=report(sold.state,d,d);assert.equal(r.revenue,50000);assert.equal(r.balances.GCash,20000);assert.equal(r.receivables,30000);assert.equal(r.availableFunds,20000);assert.equal(r.fundsPlusReceivables,50000);assert.equal(r.netCash,20000);assert.equal(r.stock.water.qty,9);
 const paid=collectReceivable(sold.state,"person",{Cash:10000,GCash:20000,Bank:0},"Paid in split",crypto.randomUUID(),actor);const after=report(paid.state,d,d);
 assert.equal(after.revenue,r.revenue);assert.equal(after.profit,r.profit);assert.equal(after.stock.water.qty,9);assert.equal(after.balances.Cash,10000);assert.equal(after.balances.GCash,40000);assert.equal(after.receivables,0);assert.equal(after.netCash,50000);assert.equal(after.collections,30000);assert.equal(customerBalances(paid.state)[0].status,"Settled");
 assert.equal(before.sales.length,0);assert.equal(before.charges.length,0);assert.deepEqual(sold.state.sales[0].payments,{Cash:0,GCash:20000,Bank:0});
});
test("opening debts create no sales or stock use; collections allocate oldest first and partial balances remain",()=>{
 const s=fixture(),opening=openingReceivable(s,"person",12000,prior,"Previous notebook",crypto.randomUUID(),actor),sold=checkout(opening.state,[{productId:"bottle",qty:1}],{Cash:0,GCash:0,Bank:0},crypto.randomUUID(),d,{customerId:"person",allowCredit:true,...{actorId:actor.id,actorName:actor.name}});
 assert.equal(report(opening.state,prior,d).revenue,0);assert.equal(ledger(opening.state).stock.water.qty,10);
 const paid=collectReceivable(sold.state,"person",{Cash:5000,GCash:10000,Bank:0},"",crypto.randomUUID(),actor);assert.deepEqual(paid.payment.allocations,[{chargeId:opening.charge.id,amount:12000},{chargeId:sold.receipt.id,amount:3000}]);assert.equal(customerBalances(paid.state)[0].balance,47000);assert.equal(customerBalances(paid.state)[0].status,"Partially paid");assert.equal(customerBalances(paid.state,prior)[0].balance,12000);assert.equal(report(paid.state,prior,prior).balances.Cash,0);
});
test("late collection changes only its own business-date cash flow and historical balance",()=>{
 const sold=checkout(fixture(),[{productId:"bottle",qty:1}],{Cash:0,GCash:0,Bank:0},crypto.randomUUID(),d,{customerId:"person",allowCredit:true});sold.state.sales[0].date=prior;sold.state.charges[0].date=prior;validateState(sold.state);
 const paid=collectReceivable(sold.state,"person",{Cash:0,GCash:0,Bank:50000},"Next-day payment",crypto.randomUUID(),actor);
 const old=report(paid.state,prior,prior),now=report(paid.state,d,d);assert.equal(old.revenue,50000);assert.equal(old.netCash,0);assert.equal(old.receivables,50000);assert.equal(now.revenue,0);assert.equal(now.collections,50000);assert.equal(now.balances.Bank,50000);assert.equal(now.receivables,0);
});
test("reject invalid or excess payments, cross-customer allocations and editing posted receivables",()=>{
 const s=openingReceivable(fixture(),"person",10000,prior,"Old debt",crypto.randomUUID(),actor).state;
 for(const amount of [0,-1,10001,NaN,Infinity])assert.throws(()=>collectReceivable(s,"person",{Cash:amount,GCash:0,Bank:0},"",crypto.randomUUID(),actor));
 const paid=collectReceivable(s,"person",{Cash:100,GCash:0,Bank:0},"",crypto.randomUUID(),actor).state;paid.customerPayments[0].customerId="other";assert.throws(()=>validateState(paid),/allocation/);
 assert.throws(()=>mutate(s,{collection:"charges",deleteId:s.charges[0].id}),/tab workflow/);assert.throws(()=>mutate(s,{collection:"restore",record:emptyState()}),/posted/);
 const archived=saveCustomer(s,{...s.customers[0],archived:true});assert.throws(()=>checkout(archived,[{productId:"bottle",qty:1}],{Cash:0,GCash:0,Bank:0},crypto.randomUUID(),d,{customerId:"person",allowCredit:true}),/active customer/);assert.equal(collectReceivable(archived,"person",{Cash:10000,GCash:0,Bank:0},"",crypto.randomUUID(),actor).state.customerPayments.length,1);
});
test("transfers change money location without changing funds, sales or debts",()=>{
 const s=openingReceivable(fixture(),"person",10000,prior,"Old debt",crypto.randomUUID(),actor).state;s.cash.push({id:"float",date:prior,kind:"opening",account:"Cash",destination:"Bank",amount:50000,note:"Float"},{id:"transfer",date:d,kind:"transfer",account:"Cash",destination:"GCash",amount:10000,note:"Move float"});
 const r=report(s,d,d);assert.equal(r.balances.Cash,40000);assert.equal(r.balances.GCash,10000);assert.equal(r.availableFunds,50000);assert.equal(r.receivables,10000);assert.equal(r.revenue,0);assert.equal(accountMovements(s,d,d).reduce((n,x)=>n+x.amount,0),0);
});
test("legacy finance backups normalize; partial schema and dangling credit are rejected",()=>{
 const s=fixture(),old=structuredClone(s) as Partial<FinanceState>;delete old.customers;delete old.charges;delete old.customerPayments;const restored=upgradeFinance(old);validateState(restored);assert.equal(restored.customers.length,0);
 const partial={...old,customers:[]};assert.throws(()=>validateState(upgradeFinance(partial)),/structure/);
 const sold=checkout(s,[{productId:"bottle",qty:1}],{Cash:0,GCash:0,Bank:0},crypto.randomUUID(),d,{customerId:"person",allowCredit:true}).state;sold.charges=[];assert.throws(()=>validateState(sold),/matching/);
});
test("public display shows only current order payments, never customer identity or previous debts",()=>{
 const x=sanitizeDisplay({lines:[{name:"Coffee",qty:1,amount:50000}],total:50000,status:"partially_paid",received:20000,remaining:30000,sample:false,customerName:"Private",phone:"123",customerBalance:999999});assert.deepEqual(x,{lines:[{name:"Coffee",qty:1,amount:50000}],total:50000,status:"partially_paid",received:20000,remaining:30000,sample:false});
 assert.throws(()=>sanitizeDisplay({...x,remaining:1}));
});
