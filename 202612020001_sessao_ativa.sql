begin;

create function mesa8_privado.acesso_atual()
returns mesa8_privado.autorizacoes
language sql
stable
security definer
set search_path = ''
as $$
  select a
  from auth.users u
  join mesa8_privado.autorizacoes a on a.email = lower(u.email)
  join auth.sessions s on s.user_id = u.id
  where u.id = auth.uid()
    and u.email_confirmed_at is not null
    and s.id = case
      when auth.jwt()->>'session_id' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
      then (auth.jwt()->>'session_id')::uuid
    end
    and (s.not_after is null or s.not_after > now())
$$;

revoke execute on function mesa8_privado.acesso_atual() from public, anon, authenticated;

create function mesa8_privado.verificar_acesso(
  acao text, mesa integer, qr text, versao integer, dados jsonb, loja text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  acesso mesa8_privado.autorizacoes;
begin
  if qr is null then
    acesso := mesa8_privado.acesso_atual();
    if acesso.email is null then
      raise exception 'Sessão ou acesso à loja inválido. Entre novamente.' using errcode = '42501';
    end if;
    if acesso.papel <> 'operador' and loja is not null and loja is distinct from acesso.loja then
      raise exception 'Esta conta pertence a outra loja.' using errcode = '42501';
    end if;
    update mesa8_privado.perfis p
       set nome = acesso.nome, papel = acesso.papel, loja = acesso.loja
     where p.usuario = auth.uid()
       and (p.nome, p.papel, p.loja) is distinct from (acesso.nome, acesso.papel, acesso.loja);
  elsif qr !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
    raise exception 'QR Code inválido.' using errcode = '22023';
  end if;
  return mesa8_privado.dispatch(acao, mesa, qr, versao, dados, loja);
end
$$;

revoke execute on function mesa8_privado.dispatch(text, integer, text, integer, jsonb, text) from public, anon, authenticated;
revoke execute on function mesa8_privado.verificar_acesso(text, integer, text, integer, jsonb, text) from public, anon, authenticated;
grant execute on function mesa8_privado.verificar_acesso(text, integer, text, integer, jsonb, text) to anon, authenticated;

create or replace function public.mesa8_api(
  acao text, mesa integer default null, qr text default null, versao integer default null,
  dados jsonb default '{}'::jsonb, loja text default null
) returns jsonb
language sql
security invoker
set search_path = ''
as $$ select mesa8_privado.verificar_acesso(acao, mesa, qr, versao, dados, loja) $$;

create or replace function mesa8_privado.eh_gerente(da_loja text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from mesa8_privado.acesso_atual() a
    where a.papel = 'gerente' and a.loja = da_loja
  )
$$;

create index mesa8_mesas_token_ativo_idx on mesa8_privado.mesas ((token::text)) where ativa;

notify pgrst, 'reload schema';
commit;
