import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {emptyState,today,upgradeFinance} from "../src/lib/model";
import {openingReceivable,collectReceivable} from "../src/lib/receivables";
import {checkout} from "../src/lib/pos";
test("customer migration, draft concurrency, immutable ledgers, role access, atomic collection retries",async()=>{
 const db=new PGlite(),owner=crypto.randomUUID(),cashier=crypto.randomUUID(),viewer=crypto.randomUUID(),employee=crypto.randomUUID(),person=crypto.randomUUID();
 try{
 await db.exec(`create schema auth;create table auth.users(id uuid primary key,email text);create role anon;create role authenticated;create role service_role bypassrls;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
 await db.exec(await readFile("supabase/migrations/202611260001_coffee_shop.sql","utf8"));await db.query("insert into auth.users values($1,'owner@example.com'),($2,'cash@example.com'),($3,'viewer@example.com'),($4,'employee@example.com')",[owner,cashier,viewer,employee]);await db.query("insert into shop_profiles values($1,'Owner','admin',true)",[owner]);
 await db.exec(await readFile("supabase/migrations/202611270002_brand_users_pos.sql","utf8"));
 await db.exec(await readFile("supabase/migrations/202612040003_customer_tabs.sql","utf8"));assert.deepEqual(upgradeFinance((await db.query<{state:ReturnType<typeof emptyState>}>("select state from shop_finance")).rows[0].state),emptyState());
 for(const [id,role]of [[cashier,"cashier"],[viewer,"viewer"],[employee,"employee"]])await db.query("select shop_manage_account($1,$2,$3,$4,true,null)",[owner,id,role,role]);
 const s=emptyState();s.customers.push({id:person,name:"Customer",phone:"",note:"",archived:false});await db.query("update shop_finance set state=$1",[s]);
 const draftId=crypto.randomUUID(),draftArgs=[cashier,person,0,[{productId:"example",qty:1}],50000,false,draftId,"draft-hash"];
 await db.query("select shop_save_parked($1,$2,$3,$4,$5,$6,$7,$8)",draftArgs);await db.query("select shop_save_parked($1,$2,$3,$4,$5,$6,$7,$8)",draftArgs);
 assert.equal((await db.query<{revision:number}>("select revision from shop_parked_orders")).rows[0].revision,1);assert.equal((await db.query<{revision:number}>("select revision from shop_finance")).rows[0].revision,1);
 await assert.rejects(db.query("select shop_save_parked($1,$2,0,$3,50000,false,$4,'changed')",[cashier,person,[{productId:"example",qty:1}],crypto.randomUUID()]),/changed/);
 await assert.rejects(db.query("select shop_save_parked($1,$2,1,$3,50000,false,$4,'other')",[owner,person,[],draftId]),/identifier/);
 const opened=openingReceivable(s,person,50000,today(),"Previous debt",crypto.randomUUID(),{id:owner,name:"Owner"});
 await assert.rejects(db.query("select shop_commit_customer($1,1,$2,$3,'opening','opening',$4)",[cashier,opened.state,opened.charge.id,{charge:opened.charge}]),/Access denied/);
 await db.query("select shop_commit_customer($1,1,$2,$3,'opening','opening',$4)",[owner,opened.state,opened.charge.id,{charge:opened.charge}]);
 const paid=collectReceivable(opened.state,person,{Cash:10000,GCash:20000,Bank:0},"Split",crypto.randomUUID(),{id:cashier,name:"Cashier"}),args=[cashier,2,paid.state,paid.payment.id,"paid","collection",{payment:paid.payment}];
 await db.query("select shop_commit_customer($1,$2,$3,$4,$5,$6,$7)",args);await db.query("select shop_commit_customer($1,$2,$3,$4,$5,$6,$7)",args);
 assert.equal((await db.query<{state:typeof s}>("select state from shop_finance")).rows[0].state.customerPayments.length,1);
 await assert.rejects(db.query("select shop_commit_customer($1,2,$2,$3,'stale','collection',$4)",[cashier,paid.state,crypto.randomUUID(),{}]),/changed/);
 await assert.rejects(db.query("select shop_commit_customer($1,3,$2,$3,'employee','collection',$4)",[employee,paid.state,crypto.randomUUID(),{}]),/access denied/);
 await assert.rejects(db.query("select shop_commit_finance($1,3,$2,$3,'settings')",[owner,s,crypto.randomUUID()]),/ledgers/);
 await assert.rejects(db.query("select shop_commit_finance($1,3,$2,$3,'restore')",[owner,emptyState(),crypto.randomUUID()]),/replacement/);
 const stocked=structuredClone(paid.state);stocked.items.push({id:"item",name:"Water",kind:"packaged",unit:"pc",packQty:1,dailyTarget:0,leadDays:0,safetyDays:0});stocked.products.push({id:"product",name:"Water",size:"1 pc",kind:"packaged",stockId:"item",price:5000,targetMargin:50,archived:false});stocked.adjustments.push({id:"stock",date:today(),itemId:"item",qty:10,value:20000,kind:"opening",reason:"Test stock"});await db.query("update shop_finance set state=$1",[stocked]);
 const sold=checkout(stocked,[{productId:"product",qty:1}],{Cash:0,GCash:0,Bank:0},crypto.randomUUID(),today(),{customerId:person,allowCredit:true,actorId:cashier,actorName:"Cashier"});
 const checkoutArgs=[cashier,3,sold.state,sold.receipt.id,"checkout","checkout",{receipt:sold.receipt},person,0];
 await assert.rejects(db.query("select shop_commit_customer($1,$2,$3,$4,$5,$6,$7,$8,$9)",checkoutArgs),/Parked order changed/);assert.equal((await db.query("select * from shop_pos_receipts")).rows.length,0);assert.deepEqual((await db.query<{state:typeof s}>("select state from shop_finance")).rows[0].state,stocked);
 checkoutArgs[8]=1;await db.query("select shop_commit_customer($1,$2,$3,$4,$5,$6,$7,$8,$9)",checkoutArgs);await db.query("select shop_commit_customer($1,$2,$3,$4,$5,$6,$7,$8,$9)",checkoutArgs);assert.equal((await db.query("select * from shop_pos_receipts")).rows.length,1);assert.equal((await db.query<{active:boolean;revision:number}>("select active,revision from shop_parked_orders")).rows[0].active,false);assert.equal((await db.query<{revision:number}>("select revision from shop_parked_orders")).rows[0].revision,2);
 const modified=structuredClone(sold.state);modified.sales[0].note="Erased receipt history";await assert.rejects(db.query("select shop_commit_finance($1,4,$2,$3,'sales')",[owner,modified,crypto.randomUUID()]),/immutable/);
 assert.equal((await db.query<{allowed:boolean}>("select has_function_privilege('service_role','shop_commit_pos(uuid,bigint,jsonb,jsonb,uuid)','execute') allowed")).rows[0].allowed,false);
 for(const id of [cashier,viewer,employee]){await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec("set role authenticated");await assert.rejects(db.query("select * from shop_parked_orders"),/permission denied/);await assert.rejects(db.query("select * from shop_customer_operations"),/permission denied/);await assert.rejects(db.query("select shop_commit_customer($1,3,$2,$3,'x','collection','{}')",[id,paid.state,crypto.randomUUID()]),/permission denied/);await db.exec("reset role");}
 }finally{await db.close();}
});
