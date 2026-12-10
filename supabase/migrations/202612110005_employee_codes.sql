begin;

-- Serialize the backfill and keep employee UUIDs, PINs and all linked records.
lock table public.shop_employees in access exclusive mode;

create function public.shop_next_employee_code() returns text
language plpgsql security definer set search_path = public as $$
declare candidate text;
begin
  perform pg_advisory_xact_lock(hashtextextended('shop:employee-code', 0));
  select lpad((n % 10000)::text, 4, '0') into candidate
  from generate_series(1000, 10999) n
  where not exists (
    select 1 from public.shop_employees e
    where e.code = lpad((n % 10000)::text, 4, '0')
  ) order by n limit 1;
  if candidate is null then
    raise exception 'All four-digit employee codes are in use.';
  end if;
  return candidate;
end $$;

revoke all on function public.shop_next_employee_code() from public, anon, authenticated;
grant execute on function public.shop_next_employee_code() to service_role;
alter table public.shop_employees alter column code set default public.shop_next_employee_code();

do $$
declare employee public.shop_employees; new_code text;
begin
  for employee in select * from public.shop_employees where code !~ '^[0-9]{4}$' order by start_date, id loop
    new_code := public.shop_next_employee_code();
    update public.shop_employees set code = new_code where id = employee.id;
    insert into public.shop_audit(action, before_data, after_data)
    values ('employee:short-code', jsonb_build_object('employee_id', employee.id, 'code', employee.code),
      jsonb_build_object('employee_id', employee.id, 'code', new_code));
  end loop;
end $$;

alter table public.shop_employees add constraint shop_employee_code_four_digits check (code ~ '^[0-9]{4}$');

commit;
