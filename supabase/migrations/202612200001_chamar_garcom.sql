-- O cliente deixa de fazer pedidos pelo QR. Pela mesa ele pode chamar o garçom
-- e pedir a conta; os pedidos passam a ser lançados pela equipe.
begin;

alter table mesa8_privado.mesas add column if not exists chamado timestamptz;

create or replace function mesa8_privado.verificar_acesso(
  acao text, mesa integer, qr text, versao integer, dados jsonb, loja text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  acesso mesa8_privado.autorizacoes;
  resultado jsonb;
  loja_id text;
  chamados jsonb;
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

  if qr is not null and acao = 'pedido' then
    raise exception 'Os pedidos são feitos pelo garçom. Toque em "Chamar garçom".' using errcode = '42501';
  end if;

  if qr is not null and acao = 'chamar' then
    update mesa8_privado.mesas m set chamado = coalesce(m.chamado, statement_timestamp())
     where m.token::text = qr and m.ativa and (verificar_acesso.loja is null or m.loja = verificar_acesso.loja);
    if not found then raise exception 'Mesa indisponível ou QR Code inválido.'; end if;
    return '{"ok":true}'::jsonb;
  end if;

  if qr is null and acao = 'atender' then
    if acesso.papel not in ('funcionario', 'gerente') then
      raise exception 'Seu perfil não tem permissão para essa ação.' using errcode = '42501';
    end if;
    update mesa8_privado.mesas m set chamado = null
     where m.loja = acesso.loja and m.numero = mesa;
    if not found then raise exception 'Mesa não encontrada.'; end if;
    return '{"ok":true}'::jsonb;
  end if;

  resultado := mesa8_privado.dispatch(acao, mesa, qr, versao, dados, loja);

  if acao = 'fechar' and acesso.loja is not null then
    update mesa8_privado.mesas m set chamado = null
     where m.loja = acesso.loja and m.numero = mesa and m.chamado is not null;
  end if;

  if acao = 'estado' and jsonb_typeof(resultado->'mesas') = 'array' then
    loja_id := resultado->>'loja';
    select coalesce(jsonb_object_agg(m.numero::text, m.chamado), '{}'::jsonb) into chamados
      from mesa8_privado.mesas m where m.loja = loja_id and m.chamado is not null;
    resultado := jsonb_set(resultado, '{mesas}', coalesce((
      select jsonb_agg(t.value || jsonb_build_object('chamado', chamados->(t.value->>'numero')) order by t.ord)
        from jsonb_array_elements(resultado->'mesas') with ordinality t(value, ord)
    ), '[]'::jsonb));
  end if;

  return resultado;
end
$$;

revoke execute on function mesa8_privado.verificar_acesso(text, integer, text, integer, jsonb, text) from public, anon, authenticated;
grant execute on function mesa8_privado.verificar_acesso(text, integer, text, integer, jsonb, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
