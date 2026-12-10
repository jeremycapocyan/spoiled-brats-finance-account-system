import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { nextSampleEmployeeCode, validEmployeeCode } from "../src/lib/employee-code";
import { today } from "../src/lib/model";

test("employee codes preserve leading zeros and accept legacy IDs during rollout", () => {
  for (const code of ["0000", "0123", "1000", "9999", "SAMPLE0001"]) assert(validEmployeeCode(code));
  for (const code of [1234, null, "123", "12345", "1e03", "12.3", "１２３４", "abcd", "1234extra"]) assert(!validEmployeeCode(code));
  assert.equal(nextSampleEmployeeCode(["1000", "1001"]), "1002");
  assert.equal(nextSampleEmployeeCode(Array.from({length: 9000}, (_, i) => String(1000 + i))), "0000");
});

test("four-digit migration preserves linked staff records and enforces unique numeric codes", async () => {
  const db = new PGlite(), owner = crypto.randomUUID(), user = crypto.randomUUID(), employee = crypto.randomUUID();
  try {
    await db.exec("create schema auth;create table auth.users(id uuid primary key,email text);create role anon;create role authenticated;create role service_role bypassrls;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;");
    await db.exec(await readFile("supabase/migrations/202611260001_coffee_shop.sql", "utf8"));
    await db.query("insert into auth.users values($1,'owner@example.com'),($2,'staff@example.com')", [owner, user]);
    await db.query("insert into shop_profiles values($1,'Owner','admin',true)", [owner]);
    for (const file of ["202611270002_brand_users_pos.sql", "202612040003_customer_tabs.sql", "202612040004_shop_operations.sql"]) await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
    await db.query("insert into shop_profiles(id,name,role,active,email) values($1,'Staff','employee',true,'staff@example.com')", [user]);
    await db.query("insert into shop_employees(id,name,email,code,start_date,schedule_start,schedule_end,workdays) values($1,'Staff','staff@example.com','ABCDEF1234','2020-01-01','08:00','16:00',array[1])", [employee]);
    await db.exec("insert into shop_employees(name,email,code,start_date,schedule_start,schedule_end,workdays) values('Existing short code','short@example.com','1000','2020-01-01','08:00','16:00',array[1]);");
    await db.query("insert into shop_attendance_pins(employee_id,salt,hash) values($1,'private-salt','private-hash')", [employee]);
    await db.query("insert into shop_staff_access values($1,true,false,'Barista')", [employee]);
    await db.query("insert into shop_attendance(employee_id,clock_in) values($1,now()-interval '1 hour')", [employee]);
    const snapshot = async () => Promise.all(["shop_finance", "shop_operations", "shop_attendance_pins", "shop_staff_access", "shop_attendance"].map(async table => (await db.query("select * from " + table)).rows));
    const before = await snapshot();
    await db.exec(await readFile("supabase/migrations/202612110005_employee_codes.sql", "utf8"));
    assert.deepEqual(await snapshot(), before);
    const staff = (await db.query<any>("select * from shop_employees where id=$1", [employee])).rows[0];
    assert.equal(staff.code, "1001"); assert.equal(staff.user_id, user);
    assert.equal((await db.query("select * from shop_audit where action='employee:short-code'")).rows.length, 1);
    await db.query("select shop_save_employee($1,$2,$3)", [owner, {...staff, name: "Edited staff"}, today()]);
    assert.equal((await db.query<any>("select code from shop_employees where id=$1", [employee])).rows[0].code, "1001");
    await db.exec("insert into shop_employees(name,email,start_date,schedule_start,schedule_end,workdays) select 'New staff', 'new'||n||'@example.com','2020-01-01','08:00','16:00',array[1] from generate_series(1,50) n;");
    const codes = (await db.query<{code:string}>("select code from shop_employees")).rows.map(e => e.code);
    assert.equal(new Set(codes).size, 52); assert(codes.every(code => /^[0-9]{4}$/.test(code)));
    for (const code of ["1001", "12345", "ABCD"]) await assert.rejects(db.query("insert into shop_employees(name,email,code,start_date,schedule_start,schedule_end,workdays) values('Bad','bad@example.com',$1,'2020-01-01','08:00','16:00',array[1])", [code]), /unique|check constraint/);
    for (const role of ["anon", "authenticated"]) {
      await db.exec("set role " + role);
      await assert.rejects(db.query("select shop_next_employee_code()"), /permission denied/);
      await db.exec("reset role");
    }
    await db.exec("insert into shop_employees(name,email,code,start_date,schedule_start,schedule_end,workdays) select 'Capacity', 'capacity'||n||'@example.com',lpad(n::text,4,'0'),'2020-01-01','08:00','16:00',array[1] from generate_series(0,9999) n where not exists(select 1 from shop_employees where code=lpad(n::text,4,'0'));");
    await assert.rejects(db.query("select shop_next_employee_code()"), /All four-digit employee codes are in use/);
  } finally { await db.close(); }
});
