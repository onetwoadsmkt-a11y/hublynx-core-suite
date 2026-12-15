-- 46 — Token de gestão do Supabase no Vault: o Core publica os modelos de e-mail sozinho (15/12/2026)
--
-- Central › Configuração de e-mail › Modelos de e-mail edita os e-mails de autenticação
-- (confirmação de cadastro, link de acesso, redefinir senha, convite, troca de e-mail) e,
-- com este token, publica direto no Supabase (Authentication › Email Templates).
-- O token fica criptografado no Vault; só o servidor do Core lê (service_role). Pode rodar mais de uma vez.
--
-- PASSO 1 — rode este arquivo inteiro (cria só a função; não grava token).
-- PASSO 2 — crie um token em https://supabase.com/dashboard/account/tokens
--           ("Generate new token", nome "Core Suite - modelos de e-mail").
-- PASSO 3 — numa consulta nova, rode trocando o texto pelo token (começa com sbp_):
--
--   do $$ begin
--     if exists (select 1 from vault.secrets where name = 'supabase_management_token') then
--       perform vault.update_secret((select id from vault.secrets where name = 'supabase_management_token'), 'COLE_O_TOKEN_AQUI');
--     else
--       perform vault.create_secret('COLE_O_TOKEN_AQUI', 'supabase_management_token', 'Token de gestão do Supabase (modelos de e-mail do Core)');
--     end if;
--   end $$;

create or replace function public.supabase_management_token()
returns text language sql stable security definer set search_path = public, vault as $$
  select s.decrypted_secret
  from vault.decrypted_secrets s
  where s.name = 'supabase_management_token'
  order by s.created_at desc
  limit 1
$$;

revoke all on function public.supabase_management_token() from public, anon, authenticated;
grant execute on function public.supabase_management_token() to service_role;

select exists (select 1 from vault.secrets where name = 'supabase_management_token') as token_no_vault;
