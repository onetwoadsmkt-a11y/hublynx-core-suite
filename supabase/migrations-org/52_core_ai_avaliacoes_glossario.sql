-- 52 — Core AI: avaliações 👍/👎 das respostas e glossário da empresa (16/12/2026)
--
-- 1) core_ai_feedback: cada pessoa avalia as respostas do chat (útil / não útil + o que esperava).
--    Quem avaliou vê as próprias; administradores da empresa veem todas em Configurações › Core AI ›
--    Avaliações, para ajustar o Core AI com as perguntas mal entendidas.
-- 2) Glossário: core_ai_knowledge passa a aceitar a categoria 'glossary' (termo → significado),
--    usada pelo roteador e pelas respostas para entender o vocabulário da empresa.
-- Não apaga nenhum dado. Pode rodar mais de uma vez.

create table if not exists public.core_ai_feedback (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null default auth.uid(),
  pergunta text not null check (length(pergunta) <= 2000),
  resposta text check (length(resposta) <= 6000),
  modulo text check (length(modulo) <= 40),
  util boolean not null,
  comentario text check (length(comentario) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists core_ai_feedback_org_idx on public.core_ai_feedback (organization_id, created_at desc);

alter table public.core_ai_feedback enable row level security;

drop policy if exists core_ai_feedback_insert on public.core_ai_feedback;
create policy core_ai_feedback_insert on public.core_ai_feedback for insert to authenticated
  with check (user_id = auth.uid() and public.is_org_member(organization_id));

drop policy if exists core_ai_feedback_select on public.core_ai_feedback;
create policy core_ai_feedback_select on public.core_ai_feedback for select to authenticated
  using (user_id = auth.uid() or public.is_org_admin(organization_id));

grant select, insert on public.core_ai_feedback to authenticated;

-- Glossário: se core_ai_knowledge tiver uma trava de categorias, refaz a trava incluindo 'glossary'
do $$
declare r record; trocou boolean := false;
begin
  for r in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.core_ai_knowledge'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%category%'
      and pg_get_constraintdef(c.oid) not ilike '%glossary%'
  loop
    execute format('alter table public.core_ai_knowledge drop constraint %I', r.conname);
    trocou := true;
  end loop;
  if trocou then
    execute $c$alter table public.core_ai_knowledge add constraint core_ai_knowledge_category_check
      check (category in ('icp','documents','forms','campaigns','commercial','instructions','glossary')) not valid$c$;
  end if;
end $$;

-- Conferência: select count(*) avaliacoes from public.core_ai_feedback;
select
  (select count(*) from public.core_ai_feedback) as avaliacoes,
  (select count(*) from public.core_ai_knowledge where category = 'glossary') as termos_no_glossario;
