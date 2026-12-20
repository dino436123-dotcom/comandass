"use strict";
let billMonth=new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Fortaleza",year:"numeric",month:"2-digit"}).format(new Date());
function dueState(store) {
  if(store.pagamento)return ["Pago","pronto"];
  const [year,month]=billMonth.split("-").map(Number);
  const days=new Date(Date.UTC(year,month,0)).getUTCDate();
  const due=billMonth+"-"+String(Math.min(days,store.vencimento)).padStart(2,"0");
  return due<today?["Atrasado","conta"]:["Pendente","novo"];
}
function storeLink(slug,area) {
  const params=new URLSearchParams({painel:area,loja:slug});
  if(route.has("demo"))params.set("demo","1");
  return home()+"?"+params;
}
function operatorPanel() {
  const stores=current.lojas;
  const paid=stores.filter(store=>store.pagamento);
  const overdue=stores.filter(store=>dueState(store)[0]==="Atrasado");
  const income=paid.reduce((total,store)=>total+store.pagamento.valor,0);
  root.innerHTML=`<div class="shell"><aside class="sidebar">${brand(true)}<nav class="sidenav"><button type="button" aria-current="page">Lojas e mensalidades</button></nav>
    <div class="side-user"><span>${safe(current.nome)}</span>${button("Sair","sair","small")}</div></aside>
    <section class="workspace"><div class="topline"><span>Painel de controle</span><span>${connectionError?safe(connectionError):"Administração"}</span></div>
    <header class="heading"><div><h1>Lojas</h1><p>Cadastre restaurantes, libere acessos e acompanhe as mensalidades.</p></div>
    <div class="primary-links"><label class="field">Mês de referência<input id="bill-month" type="month" value="${safe(billMonth)}"></label>${button("Nova loja","nova-loja")}</div></header>
    <div class="metrics">
      <section class="panel metric"><span>Recebido no mês</span><strong>${money(income)}</strong><span>${paid.length} de ${stores.length} lojas pagaram</span></section>
      <section class="panel metric"><span>Aguardando pagamento</span><strong>${stores.length-paid.length}</strong><span>${overdue.length} com vencimento passado</span></section>
      <section class="panel metric"><span>Lojas cadastradas</span><strong>${stores.length}</strong></section>
    </div><div class="stack store-list">${stores.map(store=>{
      const [status,kind]=dueState(store);
      return `<article class="panel store-card"><div class="panel-title"><h2>${safe(store.nome)}</h2>${pill(status,kind)}</div>
      <p class="note">Mensalidade de ${money(store.mensalidade)} · vence no dia ${store.vencimento}</p>
      ${store.pagamento?`<p class="note">Recebido em ${day(store.pagamento.pago_em).split("-").reverse().join("/")} · ${money(store.pagamento.valor)}</p>`:""}
      <div class="primary-links store-actions">${button("Configurar loja","editar-loja","alt",`data-slug="${safe(store.slug)}"`)}
      ${button("Acessos e links","acessos-loja","alt",`data-slug="${safe(store.slug)}"`)}
      ${button(store.pagamento?"Corrigir registro":"Registrar pagamento",store.pagamento?"reabrir-mensalidade":"registrar-mensalidade",store.pagamento?"alt":"",`data-slug="${safe(store.slug)}"`)}</div></article>`;
    }).join("")||'<section class="panel"><p class="muted">Cadastre a primeira loja para começar.</p></section>'}</div></section></div>`;
}
function editStore(store) {
  showModal(`<form data-form="loja" data-slug="${safe(store?.slug)}"><h2>${store?"Configurar loja":"Nova loja"}</h2>
    <p class="auth-feedback" data-auth-feedback role="alert" hidden></p>
    <label class="field">Nome do restaurante<input name="nome" minlength="2" maxlength="100" value="${safe(store?.nome)}" required></label>
    <label class="field">Identificador no link${store?"":" (opcional)"}<input name="slug" autocapitalize="none" spellcheck="false" placeholder="exemplo-bistro" value="${safe(store?.slug)}" ${store?"readonly":'aria-describedby="store-slug-hint" maxlength="100"'}></label>
    ${store?"":'<p class="note" id="store-slug-hint">Se deixar em branco, o identificador será criado a partir do nome.</p>'}
    <label class="field">Mensalidade (R$)<input name="mensalidade" inputmode="decimal" value="${editPrice(store?.mensalidade??0)}" maxlength="18" required></label>
    <label class="field">Dia de vencimento<input name="vencimento" type="number" min="1" max="31" value="${store?.vencimento??10}" required></label>
    ${modalFooter("Salvar loja")}</form>`);
}
function normalizeStoreSlug(name) {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").slice(0, 40).replace(/-$/, "");
}
function availableStoreSlug(name) {
  const normalized = normalizeStoreSlug(name);
  const base = normalized.length >= 3 ? normalized : normalized ? "loja-" + normalized : "loja";
  const used = new Set(current.lojas.map(store => store.slug));
  let slug = base;
  for (let index = 2; used.has(slug); index++) {
    const suffix = "-" + index;
    slug = base.slice(0, 40 - suffix.length).replace(/-$/, "") + suffix;
  }
  return slug;
}
function readMonthlyFee(value) {
  let amount = value.trim().replace(/^R\$\s*/i, "");
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(amount)) amount = amount.replace(/\./g, "");
  return readCash(amount);
}
function openStoreAccess(store) {
  showModal(`<h2>Acessos · ${safe(store.nome)}</h2><p class="note">Abra o link no aparelho da equipe. Use a conta autorizada para acessar e instalar o PWA.</p>
    <div class="primary-links"><a class="button alt" href="${safe(storeLink(store.slug,"gerente"))}" target="_blank" rel="noopener">Link do gerente</a>
    <a class="button alt" href="${safe(storeLink(store.slug,"funcionario"))}" target="_blank" rel="noopener">Link do funcionário</a></div>
    <div class="access-list">${store.acessos.map(a=>`<div class="line"><span>${safe(a.nome)}<br><small>${safe(a.email)}</small></span>${pill(a.papel==="gerente"?"Gerente":"Funcionário")}</div>`).join("")}</div>
    <form data-form="autorizar-acesso" data-slug="${safe(store.slug)}">
    <label class="field">Nome<input name="nome" minlength="2" maxlength="80" required></label>
    <label class="field">E-mail<input name="email" type="email" maxlength="254" required></label>
    <label class="field">Perfil<select name="papel" required><option value="funcionario">Funcionário</option><option value="gerente">Gerente</option></select></label>
    ${modalFooter("Autorizar acesso")}</form>`);
}
function paymentDialog(store,action) {
  const undo=action==="reabrir-mensalidade";
  showModal(`<form data-form="mensalidade" data-action="${action}" data-slug="${safe(store.slug)}"><h2>${undo?"Corrigir pagamento":"Registrar pagamento"}</h2>
    <p>${safe(store.nome)} · ${billMonth.split("-").reverse().join("/")} · ${money(undo?store.pagamento.valor:store.mensalidade)}</p>
    <p class="note">${undo?"A mensalidade voltará a aparecer como em aberto.":"Confirme depois de conferir o recebimento."}</p>
    ${modalFooter(undo?"Voltar para em aberto":"Marcar como pago")}</form>`);
}
async function submitOperator(kind,form,data) {
  const existingSlug=form.dataset.slug;
  if(kind==="loja"){
    const nome=data.nome.trim(), typedSlug=data.slug.trim();
    const mensalidade=readMonthlyFee(data.mensalidade), vencimento=Number(data.vencimento);
    if(nome.length<2 || nome.length>100)throw new Error("Informe um nome de restaurante com 2 a 100 caracteres.");
    if(mensalidade===null || mensalidade>99999999)throw new Error("Informe uma mensalidade entre R$ 0,00 e R$ 999.999,99.");
    if(!Number.isInteger(vencimento) || vencimento<1 || vencimento>31)throw new Error("Escolha um dia de vencimento entre 1 e 31.");
    const slug=existingSlug || (typedSlug ? normalizeStoreSlug(typedSlug) : availableStoreSlug(nome));
    if(slug.length<3)throw new Error("Use pelo menos 3 caracteres no identificador ou deixe o campo em branco.");
    await rpc("salvar-loja",{dados:{slug,nome,mensalidade,vencimento,editar:Boolean(existingSlug)}});
  }
  if(kind==="autorizar-acesso"){
    if(data.nome.trim().length<2)throw new Error("Informe o nome da pessoa.");
    await rpc(kind,{dados:{slug:existingSlug,nome:data.nome.trim(),email:data.email.trim().toLowerCase(),papel:data.papel}});
  }
  if(kind==="mensalidade")await rpc(form.dataset.action,{dados:{slug:existingSlug,mes:billMonth}});
  modal.close();
  await reload(true);
  const message={loja:existingSlug?"Configuração da loja salva.":"Loja cadastrada.", "autorizar-acesso":"Acesso autorizado. A pessoa pode criar a própria senha.", mensalidade:"Registro de mensalidade atualizado."};
  notify(message[kind]);
}
