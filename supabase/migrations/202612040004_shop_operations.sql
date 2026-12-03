begin;
update public.shop_finance set state=state||jsonb_build_object('giftIssues','[]'::jsonb),revision=revision+1 where not state?'giftIssues';
create table public.shop_operations(id boolean primary key default true check(id),revision bigint not null default 0,state jsonb not null);
insert into public.shop_operations(state) values('{"vouchers":[],"rates":[],"runs":[],"payouts":[],"days":[],"reports":[],"fund":{"enabled":false,"activatedAt":"","excludedOrders":[],"excludedSales":[],"excludedPayments":[],"excludedPurchases":[],"excludedExpenses":[]},"fundMoves":[],"fundRebalances":[]}');
create table public.shop_staff_access(employee_id uuid primary key references public.shop_employees,can_transact boolean not null default false,can_expense boolean not null default false,public_name text not null default '' check(length(public_name)<=80));
create table public.shop_staff_sessions(token_hash text primary key,employee_id uuid not null references public.shop_employees,pin_version uuid not null,expires_at timestamptz not null,last_seen timestamptz not null default now());
create table public.shop_protected_expenses(id text primary key,record jsonb not null);
alter table public.shop_operations enable row level security;
alter table public.shop_staff_access enable row level security;
alter table public.shop_staff_sessions enable row level security;
alter table public.shop_protected_expenses enable row level security;
grant all on public.shop_operations,public.shop_staff_access,public.shop_staff_sessions,public.shop_protected_expenses to service_role;

create function public.shop_can_pos(p_actor uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from shop_profiles p where p.id=p_actor and p.active and (p.role in ('admin','cashier') or exists(select 1 from shop_employees e join shop_staff_access a on a.employee_id=e.id where e.user_id=p.id and e.active and a.can_transact)))
$$;

create function public.shop_commit_business(p_actor uuid,p_revision bigint,p_ops_revision bigint,p_state jsonb,p_ops jsonb,p_operation uuid,p_hash text,p_kind text,p_result jsonb,p_staff_token text default null,p_draft_customer text default null,p_draft_revision bigint default null) returns jsonb language plpgsql security definer set search_path=public as $$
declare f shop_finance; o shop_operations; previous shop_customer_operations; role_name text; staff_id uuid; staff_attendance uuid; v_draft shop_parked_orders; changed text[];
begin
 select role into role_name from shop_profiles where id=p_actor and active; if not found then raise exception 'Access denied'; end if;
 if p_kind not in ('checkout','voucher','gift-issue','tax','rate','payroll','payroll-payment','fund-activate','fund-move','day-open','handover','day-close','pos-expense','report-review') then raise exception 'Invalid operation'; end if;
 select * into f from shop_finance where id=true for update;
 select * into o from shop_operations where id=true for update;
 select * into previous from shop_customer_operations where id=p_operation;
 if found then if previous.actor<>p_actor or previous.kind<>p_kind or previous.payload_hash<>p_hash then raise exception 'Operation identifier already used'; end if; return previous.result; end if;
 if f.revision<>p_revision or o.revision<>p_ops_revision then raise exception 'Records changed. Refresh and retry.' using errcode='40001'; end if;
 if p_staff_token is not null then
   select e.id into staff_id from shop_staff_sessions s join shop_employees e on e.id=s.employee_id join shop_attendance_pins pin on pin.employee_id=e.id join shop_profiles p on p.id=e.user_id
   where s.token_hash=p_staff_token and s.pin_version=pin.version and s.expires_at>now() and s.last_seen>now()-interval '15 minutes' and e.active and p.active and p.id=p_actor;
   if not found then raise exception 'Unlock your employee session again'; end if;
   perform 1 from shop_employees where id=staff_id for update;
   select id into staff_attendance from shop_attendance where employee_id=staff_id and clock_out is null and not voided for update;
 end if;
 if p_kind in ('checkout','day-open','handover','day-close','pos-expense') then
   if staff_id is null or staff_attendance is null then raise exception 'Unlock your employee session and Time In before POS transactions'; end if;
   if p_kind='pos-expense' then
     if not exists(select 1 from shop_staff_access where employee_id=staff_id and can_expense) then raise exception 'POS expense permission required'; end if;
   elsif not exists(select 1 from shop_staff_access where employee_id=staff_id and can_transact) then raise exception 'POS transaction permission required'; end if;
 elsif role_name<>'admin' and not(p_kind='gift-issue' and staff_id is not null and staff_attendance is not null and exists(select 1 from shop_staff_access where employee_id=staff_id and can_transact)) then raise exception 'Administrator access required'; end if;
 if p_kind='checkout' then
   if p_result->'receipt'->>'cashierId' is distinct from staff_id::text or p_result->'receipt'->>'attendanceId' is distinct from staff_attendance::text then raise exception 'Invalid cashier identity'; end if;
   if not exists(select 1 from shop_employees e join shop_attendance a on a.employee_id=e.id where e.id=(p_result->'receipt'->>'baristaId')::uuid and e.active and a.clock_out is null and not a.voided) then raise exception 'Select a barista currently on duty'; end if;
   if not exists(select 1 from jsonb_array_elements(o.state->'days') d where d->>'id'=p_result->'receipt'->>'dayId' and d->>'date'=(now() at time zone 'Asia/Manila')::date::text and d->>'closedAt' is null) then raise exception 'Open the business day before selling'; end if;
 end if;
 changed=case p_kind when 'checkout' then array['sales','charges'] when 'gift-issue' then array['giftIssues'] when 'payroll-payment' then array['expenses'] when 'pos-expense' then array['expenses'] when 'day-open' then array['cash'] when 'tax' then array['settings'] else array[]::text[] end;
 if (f.state-changed) is distinct from (p_state-changed) then raise exception 'Invalid financial update'; end if;
 if p_kind in ('payroll-payment','pos-expense') then
   if not ((p_state->'expenses') @> (f.state->'expenses')) or jsonb_array_length(p_state->'expenses')<>jsonb_array_length(f.state->'expenses')+1 then raise exception 'Expense must be appended once'; end if;
   insert into shop_protected_expenses select e->>'id',e from jsonb_array_elements(p_state->'expenses') e where not f.state->'expenses' @> jsonb_build_array(e);
 end if;
 if p_draft_customer is not null then
   if p_kind<>'checkout' then raise exception 'Invalid draft operation'; end if;
   select * into v_draft from shop_parked_orders where customer_id=p_draft_customer for update;
   if not found or not v_draft.active or v_draft.revision<>p_draft_revision then raise exception 'Parked order changed. Refresh before serving.' using errcode='40001'; end if;
   if p_result->'receipt'->>'customerId' is distinct from p_draft_customer then raise exception 'Draft customer mismatch'; end if;
   update shop_parked_orders set active=false,revision=revision+1,lines='[]',quoted_total=0,updated_at=now(),actor=p_actor where customer_id=p_draft_customer;
 end if;
 if p_kind='checkout' then
   if p_result->'receipt'->>'id' is distinct from p_operation::text or (p_result->'receipt'->>'date')::date<>(now() at time zone 'Asia/Manila')::date then raise exception 'Invalid receipt'; end if;
   insert into shop_pos_receipts(id,actor,date,receipt) values(p_operation,p_actor,(p_result->'receipt'->>'date')::date,p_result->'receipt');
 end if;
 update shop_finance set state=p_state,revision=revision+1 where id=true;
 update shop_operations set state=p_ops,revision=revision+1 where id=true;
 insert into shop_finance_operations(id,revision,actor) values(p_operation,f.revision+1,p_actor);
 insert into shop_customer_operations values(p_operation,p_actor,p_kind,p_hash,p_result,now());
 insert into shop_audit(actor,action,after_data) values(p_actor,'operations:'||p_kind,jsonb_build_object('operation',p_operation,'employee',staff_id,'financeRevision',f.revision+1,'operationsRevision',o.revision+1));
 return p_result;
end $$;

-- Guard ordinary finance updates and restores as well as dedicated operations.
create function public.shop_guard_finance_operations() returns trigger language plpgsql set search_path=public as $$
begin
 if exists(select 1 from shop_protected_expenses e where not new.state->'expenses' @> jsonb_build_array(e.record)) then raise exception 'Posted POS and payroll expenses are immutable'; end if;
 if old.state?'giftIssues' and not ((new.state->'giftIssues') @> (old.state->'giftIssues')) then raise exception 'Paid gift issues are immutable'; end if;
 return new;
end $$;
create trigger shop_finance_operations_guard before update on public.shop_finance for each row execute function public.shop_guard_finance_operations();

revoke all on function public.shop_can_pos(uuid),public.shop_commit_business(uuid,bigint,bigint,jsonb,jsonb,uuid,text,text,jsonb,text,text,bigint) from public,anon,authenticated;
grant execute on function public.shop_can_pos(uuid),public.shop_commit_business(uuid,bigint,bigint,jsonb,jsonb,uuid,text,text,jsonb,text,text,bigint) to service_role;
create or replace function public.shop_save_parked(p_actor uuid,p_customer text,p_revision bigint,p_lines jsonb,p_quote bigint,p_cancel boolean,p_operation uuid,p_hash text) returns jsonb language plpgsql security definer set search_path=public as $$
declare v shop_parked_orders; previous shop_customer_operations; result jsonb; v_name text;
begin
 select name into v_name from shop_profiles where id=p_actor and active and shop_can_pos(p_actor); if not found then raise exception 'POS access denied'; end if;
 -- Same lock order as checkout makes park/edit/serve atomic across devices.
 perform 1 from shop_finance where id=true for update;
 select * into previous from shop_customer_operations where id=p_operation;
 if found then if previous.actor<>p_actor or previous.payload_hash<>p_hash or previous.kind<>'draft' then raise exception 'Operation identifier already used'; end if; return previous.result; end if;
 if not exists(select 1 from shop_finance f,jsonb_array_elements(f.state->'customers') c where c->>'id'=p_customer and (p_cancel or not (c->>'archived')::boolean)) then raise exception 'Customer unavailable'; end if;
 if p_quote<0 or jsonb_typeof(p_lines)<>'array' or (not p_cancel and jsonb_array_length(p_lines)=0) then raise exception 'Invalid parked order'; end if;
 insert into shop_parked_orders(customer_id,actor,actor_name) values(p_customer,p_actor,v_name) on conflict(customer_id) do nothing;
 select * into v from shop_parked_orders where customer_id=p_customer for update;
 if v.revision<>p_revision then raise exception 'Parked order changed. Refresh before saving.' using errcode='40001'; end if;
 update shop_parked_orders set revision=revision+1,active=not p_cancel,lines=case when p_cancel then '[]'::jsonb else p_lines end,quoted_total=case when p_cancel then 0 else p_quote end,updated_at=now(),actor=p_actor,actor_name=v_name where customer_id=p_customer returning * into v;
 result=jsonb_build_object('ok',true);
 insert into shop_customer_operations values(p_operation,p_actor,'draft',p_hash,result,now());
 insert into shop_audit(actor,action,after_data) values(p_actor,case when p_cancel then 'tab:cancel-draft' else 'tab:park' end,jsonb_build_object('customer',p_customer,'revision',v.revision));
 return result;
end $$;
create or replace function public.shop_commit_customer(p_actor uuid,p_revision bigint,p_state jsonb,p_operation uuid,p_hash text,p_kind text,p_result jsonb,p_draft_customer text default null,p_draft_revision bigint default null) returns jsonb language plpgsql security definer set search_path=public as $$
declare old shop_finance; previous shop_customer_operations; v_role text; v_draft shop_parked_orders;
begin
 select role into v_role from shop_profiles where id=p_actor and active and shop_can_pos(p_actor); if not found then raise exception 'POS access denied'; end if;
 if p_kind not in ('customer','opening','collection','checkout') or (p_kind='opening' and v_role<>'admin') then raise exception 'Access denied'; end if;
 select * into old from shop_finance where id=true for update;
 select * into previous from shop_customer_operations where id=p_operation;
 if found then if previous.actor<>p_actor or previous.payload_hash<>p_hash or previous.kind<>p_kind then raise exception 'Operation identifier already used'; end if; return previous.result; end if;
 if old.revision<>p_revision then raise exception 'Records changed. Refresh and retry.' using errcode='40001'; end if;
 if p_kind='customer' and (old.state-'customers') is distinct from (p_state-'customers') then raise exception 'Invalid customer update'; end if;
 if p_kind='opening' and (old.state-'charges') is distinct from (p_state-'charges') then raise exception 'Invalid opening update'; end if;
 if p_kind='collection' and (old.state-'customerPayments') is distinct from (p_state-'customerPayments') then raise exception 'Invalid collection update'; end if;
 if p_kind='checkout' and (old.state-array['sales','charges']) is distinct from (p_state-array['sales','charges']) then raise exception 'Invalid checkout update'; end if;
 if p_draft_customer is not null then
   if p_kind<>'checkout' then raise exception 'Draft can only be served by checkout'; end if;
   select * into v_draft from shop_parked_orders where customer_id=p_draft_customer for update;
   if not found or not v_draft.active or v_draft.revision<>p_draft_revision then raise exception 'Parked order changed. Refresh before serving.' using errcode='40001'; end if;
   if p_result->'receipt'->>'customerId' is distinct from p_draft_customer then raise exception 'Draft customer mismatch'; end if;
   update shop_parked_orders set active=false,revision=revision+1,lines='[]',quoted_total=0,updated_at=now(),actor=p_actor where customer_id=p_draft_customer;
 end if;
 update shop_finance set state=p_state,revision=revision+1 where id=true;
 if p_kind='checkout' then
   if p_result->'receipt'->>'id' is distinct from p_operation::text or (p_result->'receipt'->>'date')::date<>(now() at time zone 'Asia/Manila')::date then raise exception 'Invalid receipt'; end if;
   insert into shop_pos_receipts(id,actor,date,receipt) values(p_operation,p_actor,(p_result->'receipt'->>'date')::date,p_result->'receipt');
 end if;
 insert into shop_finance_operations(id,revision,actor) values(p_operation,old.revision+1,p_actor);
 insert into shop_customer_operations values(p_operation,p_actor,p_kind,p_hash,p_result,now());
 insert into shop_audit(actor,action,before_data,after_data) values(p_actor,'tab:'||p_kind,old.state,p_state);
 return p_result;
end $$;
create function public.shop_commit_finance_budget(p_actor uuid,p_revision bigint,p_ops_revision bigint,p_state jsonb,p_ops jsonb,p_operation uuid,p_action text) returns bigint language plpgsql security definer set search_path=public as $$
declare current_ops shop_operations; result bigint;
begin
 if not exists(select 1 from shop_profiles where id=p_actor and active and role='admin') then raise exception 'Access denied'; end if;
 perform 1 from shop_finance where id=true for update;
 select * into current_ops from shop_operations where id=true for update;
 select revision into result from shop_finance_operations where id=p_operation; if found then return result; end if;
 if current_ops.revision<>p_ops_revision then raise exception 'Budget records changed. Refresh and retry.' using errcode='40001'; end if;
 if (select state->'giftIssues' from shop_finance where id=true) is distinct from (p_state->'giftIssues') then raise exception 'Gift credit requires the voucher workflow'; end if;
 if p_action='restore' and (current_ops.state->'fund'->>'enabled'='true' or jsonb_array_length(current_ops.state->'runs')>0 or jsonb_array_length(current_ops.state->'days')>0 or jsonb_array_length(current_ops.state->'vouchers')>0) then raise exception 'Posted operations prevent backup replacement'; end if;
 result=shop_commit_finance(p_actor,p_revision,p_state,p_operation,p_action);
 if (current_ops.state-'fundRebalances') is distinct from (p_ops-'fundRebalances') then raise exception 'Invalid budget update'; end if;
 update shop_operations set state=p_ops,revision=revision+1 where id=true;
 return result;
end $$;
revoke all on function public.shop_commit_finance_budget(uuid,bigint,bigint,jsonb,jsonb,uuid,text) from public,anon,authenticated;
grant execute on function public.shop_commit_finance_budget(uuid,bigint,bigint,jsonb,jsonb,uuid,text) to service_role;
commit;
