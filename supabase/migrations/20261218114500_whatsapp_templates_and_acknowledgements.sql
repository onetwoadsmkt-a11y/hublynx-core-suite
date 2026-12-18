create table public.core_wa_acknowledgements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  accepted_at timestamptz not null default now(),
  notice_version text not null default 'baileys-v1'
);
create table public.core_wa_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null check(length(trim(title)) between 1 and 80),
  body text not null check(length(trim(body)) between 1 and 4096),
  unique(organization_id,title)
);
alter table public.core_wa_acknowledgements enable row level security;
alter table public.core_wa_templates enable row level security;
revoke all on public.core_wa_acknowledgements,public.core_wa_templates from public,anon,authenticated;
grant select,insert on public.core_wa_acknowledgements to service_role;
grant select,insert,update,delete on public.core_wa_templates to service_role;
insert into public.core_wa_templates(organization_id,title,body)
select w.organization_id,t.title,t.body from public.core_whatsapp w cross join (values
('Primeiro contato','Olá, {primeiro_nome}! Obrigado pelo seu interesse. O que você gostaria de saber primeiro?'),
('Agendar conversa','Olá, {primeiro_nome}! Qual dia e horário ficam melhores para conversarmos?'),
('Retomar contato','Oi, {primeiro_nome}! Ficou alguma dúvida sobre a nossa última conversa? Posso ajudar por aqui.'),
('Após a reunião','Olá, {primeiro_nome}! Obrigado pelo seu tempo hoje. Podemos confirmar o próximo passo que combinamos?'),
('Franquia ValeSafe','Olá, {primeiro_nome}! Aqui é da ValeSafe Expansão. Em qual cidade você pretende abrir sua franquia?')
) as t(title,body) where w.instance='valesafe-expansao';