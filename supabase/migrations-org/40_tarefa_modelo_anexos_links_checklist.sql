-- 40_tarefa_modelo_anexos_links_checklist.sql
-- Modelo de projeto: cada tarefa padrão pode ter ARQUIVOS, LINKS e CHECKLIST (itens ou perguntas).
-- Ao aplicar o modelo, tudo é copiado para a tarefa do projeto.
-- Seguro para rodar mais de uma vez. Não apaga nem altera dados existentes.

-- 1) Tarefas padrão do modelo
alter table public.project_template_tasks
  add column if not exists checklist   jsonb not null default '[]'::jsonb,  -- [{label, kind: item|question}]
  add column if not exists links       jsonb not null default '[]'::jsonb,  -- [{title, url}]
  add column if not exists attachments jsonb not null default '[]'::jsonb;  -- [{id, name, path, size, mime}]

-- 2) Tarefas do projeto: links
alter table public.tasks
  add column if not exists links jsonb not null default '[]'::jsonb;

-- 3) Checklist da tarefa: item (marcar) ou pergunta (responder)
alter table public.task_checklists
  add column if not exists kind text not null default 'item',
  add column if not exists answer text,
  add column if not exists answered_by uuid references auth.users(id) on delete set null,
  add column if not exists answered_at timestamptz;
do $$ begin
  alter table public.task_checklists add constraint task_checklists_kind_chk check (kind in ('item', 'question'));
exception when duplicate_object then null; end $$;

-- 4) Quem trabalha na tarefa: vê a tarefa e pode editá-la (editor/gestor do projeto,
--    ou executor responsável por ela). Tarefa sem projeto: qualquer pessoa da empresa.
create or replace function public.can_work_task(_task uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tasks t
    where t.id = _task and t.organization_id is not null
      and public.is_org_member(t.organization_id)
      and (
        t.project_id is null
        or public.can_edit_project(t.project_id)
        or (public.project_role(t.project_id) = 'executor' and t.assignee_id = auth.uid())
      )
  )
$$;
grant execute on function public.can_work_task(uuid) to authenticated;

-- Checklist: antes só o dono via/marcava. Agora toda a equipe que vê a tarefa lê,
-- e quem trabalha nela marca, responde, inclui e tira itens.
drop policy if exists "team reads task checklist" on public.task_checklists;
drop policy if exists "team writes task checklist" on public.task_checklists;
drop policy if exists "team updates task checklist" on public.task_checklists;
drop policy if exists "team deletes task checklist" on public.task_checklists;
create policy "team reads task checklist" on public.task_checklists for select to authenticated
  using (public.can_view_task(task_id));
create policy "team writes task checklist" on public.task_checklists for insert to authenticated
  with check (owner_id = auth.uid() and public.can_work_task(task_id));
create policy "team updates task checklist" on public.task_checklists for update to authenticated
  using (public.can_work_task(task_id)) with check (public.can_work_task(task_id));
create policy "team deletes task checklist" on public.task_checklists for delete to authenticated
  using (public.can_work_task(task_id));

-- Conferência
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'project_template_tasks'
     and column_name in ('checklist', 'links', 'attachments')) as colunas_modelo_ok_3,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'tasks' and column_name = 'links') as links_tarefa_ok_1,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'task_checklists'
     and column_name in ('kind', 'answer', 'answered_by', 'answered_at')) as checklist_ok_4;
