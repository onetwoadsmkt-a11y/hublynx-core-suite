-- 41 · Venda de assinaturas pelo Asaas (Pix, boleto e cartão recorrente).
-- Rodar no SQL Editor do Supabase do Core. Só ADICIONA colunas e uma tabela; não altera dados.
-- Pode rodar de novo sem problema.
begin;

-- Dados de cobrança da assinatura de cada empresa (uma linha por empresa: subscriptions_org_key).
alter table public.subscriptions
  add column if not exists billing_cycle text check (billing_cycle in ('mensal', 'anual')),
  add column if not exists billing_status text check (billing_status in ('pendente', 'ativo', 'atrasado', 'cancelado')),
  add column if not exists asaas_customer_id text,
  add column if not exists asaas_subscription_id text,
  add column if not exists last_invoice_url text,
  add column if not exists last_payment_at timestamptz,
  add column if not exists billing_document text,
  add column if not exists billing_email text;

create index if not exists subscriptions_asaas_subscription_idx
  on public.subscriptions (asaas_subscription_id) where asaas_subscription_id is not null;

-- Avisos recebidos do Asaas (webhook). O id do evento é único: o mesmo aviso nunca é aplicado duas vezes.
create table if not exists public.billing_events (
  id bigint generated always as identity primary key,
  provider text not null default 'asaas',
  event_id text not null,
  event text not null,
  payment_id text,
  asaas_subscription_id text,
  organization_id uuid references public.organizations(id) on delete set null,
  payload jsonb not null,
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);
create index if not exists billing_events_org_idx on public.billing_events (organization_id, created_at desc);

-- Só o servidor (chave de serviço) lê e grava: RLS ligada e nenhuma política para usuários.
alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;
grant all on public.billing_events to service_role;

commit;

-- Conferência: deve trazer 8 colunas e a tabela.
select 'colunas de cobrança' as item, count(*)::text as resultado from information_schema.columns
 where table_schema = 'public' and table_name = 'subscriptions'
   and column_name in ('billing_cycle','billing_status','asaas_customer_id','asaas_subscription_id','last_invoice_url','last_payment_at','billing_document','billing_email')
union all
select 'tabela billing_events', count(*)::text from information_schema.tables
 where table_schema = 'public' and table_name = 'billing_events';
