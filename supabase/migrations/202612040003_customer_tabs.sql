-- Add customer ledgers without modifying existing paid sales or their receipts.
begin;
update public.shop_finance set state=state||jsonb_build_object('customers','[]'::jsonb,'charges','[]'::jsonb,'customerPayments','[]'::jsonb),revision=revision+1;
create table public.shop_customer_operations(id uuid primary key,actor uuid not null references public.shop_profiles,kind text not null,payload_hash text not null,result jsonb not null,created_at timestamptz not null default now());
create table public.shop_parked_orders(customer_id text primary key,id uuid not null unique default gen_random_uuid(),revision bigint not null default 0,active boolean not null default false,lines jsonb not null default '[]',quoted_total bigint not null default 0,updated_at timestamptz not null default now(),actor uuid not null references public.shop_profiles,actor_name text not null);
alter table public.shop_customer_operations enable row level security;
alter table public.shop_parked_orders enable row level security;
grant all on public.shop_customer_operations,public.shop_parked_orders to service_role;

create function public.shop_save_parked(p_actor uuid,p_customer text,p_revision bigint,p_lines jsonb,p_quote bigint,p_cancel boolean,p_operation uuid,p_hash text) returns jsonb language plpgsql security definer set search_path=public as $$
declare v shop_parked_orders; previous shop_customer_operations; result jsonb; v_name text;
begin
 select name into v_name from shop_profiles where id=p_actor and active and role in ('admin','cashier'); if not found then raise exception 'POS access denied'; end if;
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

create function public.shop_commit_customer(p_actor uuid,p_revision bigint,p_state jsonb,p_operation uuid,p_hash text,p_kind text,p_result jsonb,p_draft_customer text default null,p_draft_revision bigint default null) returns jsonb language plpgsql security definer set search_path=public as $$
declare old shop_finance; previous shop_customer_operations; v_role text; v_draft shop_parked_orders;
begin
 select role into v_role from shop_profiles where id=p_actor and active and role in ('admin','cashier'); if not found then raise exception 'POS access denied'; end if;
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

-- Ordinary finance writes cannot erase or rewrite customer ledgers.
create or replace function public.shop_commit_finance(p_actor uuid,p_revision bigint,p_state jsonb,p_operation uuid,p_action text) returns bigint language plpgsql security definer set search_path=public as $$
declare v shop_finance; v_existing bigint;
begin
 if not exists(select 1 from shop_profiles where id=p_actor and active and role='admin') then raise exception 'Access denied' using errcode='42501'; end if;
 select * into v from shop_finance where id=true for update;
 select revision into v_existing from shop_finance_operations where id=p_operation;
 if found then return v_existing; end if;
 if v.revision<>p_revision then raise exception 'Revision conflict' using errcode='40001'; end if;
 if p_action='restore' then
   if jsonb_array_length(v.state->'charges')>0 or jsonb_array_length(v.state->'customerPayments')>0 or exists(select 1 from shop_pos_receipts) then raise exception 'Posted transactions prevent backup replacement'; end if;
 else
   if (v.state->'customers') is distinct from (p_state->'customers') or (v.state->'charges') is distinct from (p_state->'charges') or (v.state->'customerPayments') is distinct from (p_state->'customerPayments') then raise exception 'Customer ledgers require the tab workflow'; end if;
   if exists(select 1 from jsonb_array_elements(v.state->'sales') sale where exists(select 1 from shop_pos_receipts r where r.date=(sale->>'date')::date) and not (p_state->'sales' @> jsonb_build_array(sale))) then raise exception 'Posted POS sales are immutable'; end if;
 end if;
 update shop_finance set state=p_state,revision=v.revision+1 where id=true;
 insert into shop_finance_operations(id,revision,actor) values(p_operation,v.revision+1,p_actor);
 insert into shop_audit(actor,action,before_data,after_data) values(p_actor,'finance:'||p_action,v.state,p_state);
 return v.revision+1;
end $$;
revoke all on function public.shop_save_parked(uuid,text,bigint,jsonb,bigint,boolean,uuid,text),public.shop_commit_customer(uuid,bigint,jsonb,uuid,text,text,jsonb,text,bigint) from public,anon,authenticated;
grant execute on function public.shop_save_parked(uuid,text,bigint,jsonb,bigint,boolean,uuid,text),public.shop_commit_customer(uuid,bigint,jsonb,uuid,text,text,jsonb,text,bigint) to service_role;
-- Retire the old checkout writer so outdated servers cannot bypass tab records.
revoke execute on function public.shop_commit_pos(uuid,bigint,jsonb,jsonb,uuid) from service_role;
commit;
