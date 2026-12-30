create table public.billing_accounts (
  user_id uuid primary key references auth.users(id) on delete restrict,
  stripe_customer_id text unique,
  checkout_attempt uuid,
  checkout_plan text check (checkout_plan in ('monthly','yearly')),
  checkout_expires_at timestamptz,
  stripe_session_id text,
  risk_review boolean not null default false,
  last_status text not null default 'none',
  last_checked_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.billing_accounts enable row level security;
revoke all on public.billing_accounts from anon, authenticated, public;
grant select, insert, update, delete on public.billing_accounts to service_role;

create table public.billing_events (
  event_id text primary key,
  event_type text not null,
  stripe_customer_id text,
  created_at timestamptz not null default now()
);
alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated, public;
grant select, insert, update, delete on public.billing_events to service_role;

create function public.reserve_billing_checkout(p_user_id uuid, p_plan text)
returns public.billing_accounts
language plpgsql security invoker set search_path = ''
as $$
declare a public.billing_accounts;
begin
  if p_plan not in ('monthly','yearly') then raise exception 'invalid plan'; end if;
  select * into a from public.billing_accounts where user_id=p_user_id for update;
  if not found or a.stripe_customer_id is null then raise exception 'billing account missing'; end if;
  if a.checkout_attempt is null or a.checkout_expires_at <= now() then
    update public.billing_accounts set checkout_attempt=gen_random_uuid(),checkout_plan=p_plan,
      checkout_expires_at=now()+interval '45 minutes',stripe_session_id=null
    where user_id=p_user_id returning * into a;
  end if;
  return a;
end;
$$;
revoke all on function public.reserve_billing_checkout(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_billing_checkout(uuid,text) to service_role;