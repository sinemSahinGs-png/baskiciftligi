-- Durable barkod / shipping-label queue for serverless (Vercel).
-- Service-role only; browser clients never touch this row.

create table if not exists public.shipping_label_state (
  id text primary key check (id = 'default'),
  state jsonb not null default '{}'::jsonb,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.shipping_label_state (id, state, version)
values ('default', '{}'::jsonb, 0)
on conflict (id) do nothing;

alter table public.shipping_label_state enable row level security;

revoke all on public.shipping_label_state from anon, authenticated;

-- Vercel uses the service role key; without this grant barkod works only on localhost disk.
grant select, insert, update, delete on public.shipping_label_state to service_role;
