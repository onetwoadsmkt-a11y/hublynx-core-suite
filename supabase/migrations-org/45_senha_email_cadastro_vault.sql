-- 45 — Senha da caixa contato@coresuitecrm.com.br guardada no Vault do Supabase (15/12/2026)
--
-- O cadastro da landing envia o e-mail de confirmação SOMENTE por contato@coresuitecrm.com.br
-- (Hostinger). A senha fica criptografada no Vault do Supabase e só o servidor do Core lê
-- (função signup_smtp_password, permitida apenas ao service_role). Pode rodar mais de uma vez.
--
-- PASSO 1 — rode este arquivo inteiro (cria só a função; não grava senha).
-- PASSO 2 — numa consulta nova, rode UMA das linhas abaixo trocando o texto pela senha da caixa
--           (a senha da caixa de e-mail contato@ no painel da Hostinger):
--
--   Primeira vez:
--   select vault.create_secret('COLE_A_SENHA_AQUI', 'signup_smtp_password', 'Senha da caixa contato@coresuitecrm.com.br');
--
--   Para trocar a senha depois:
--   select vault.update_secret((select id from vault.secrets where name = 'signup_smtp_password'), 'COLE_A_NOVA_SENHA');
--
-- PASSO 3 — no Core, Central Administrativa › Configuração de e-mail › "Enviar teste".

create extension if not exists supabase_vault;

create or replace function public.signup_smtp_password()
returns text language sql stable security definer set search_path = public, vault as $$
  select s.decrypted_secret
  from vault.decrypted_secrets s
  where s.name = 'signup_smtp_password'
  order by s.created_at desc
  limit 1
$$;

revoke all on function public.signup_smtp_password() from public, anon, authenticated;
grant execute on function public.signup_smtp_password() to service_role;

-- Conferência (não mostra a senha): true = a senha já está no Vault
select exists (select 1 from vault.secrets where name = 'signup_smtp_password') as senha_no_vault;
