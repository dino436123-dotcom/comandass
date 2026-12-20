"use strict";
const root=document.querySelector("#app"), modal=document.querySelector("#modal"), notification=document.querySelector("#toast");
const query=new URLSearchParams(location.search);
const qr=query.get("mesa"), requestedRole=query.get("painel");
const role=Object.hasOwn(accessProfiles,requestedRole)?requestedRole:null;
if (!qr && live && ["gerente","funcionario"].includes(role)) document.querySelector('link[rel="manifest"]').href="./"+role+".webmanifest";
const session=readSession;
const home=()=>location.pathname || "/";
const url=(key,value,slug=requestedShop)=>{
  const params=new URLSearchParams({[key]:value});
  if(slug)params.set("loja",slug);
  if(route.has("demo"))params.set("demo","1");
  return home()+"?"+params;
};
const safe=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const brl=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
const money=value=>brl.format((value??0)/100);
const timezone="America/Fortaleza";
const hourText=new Intl.DateTimeFormat("pt-BR",{timeZone:timezone,hour:"2-digit",minute:"2-digit"});
const hourIndex=new Intl.DateTimeFormat("en-GB",{timeZone:timezone,hour:"2-digit",hourCycle:"h23"});
const dateKey=new Intl.DateTimeFormat("sv-SE",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"});
const day=stamp=>dateKey.format(new Date(stamp));
const time=stamp=>hourText.format(new Date(stamp));
const today=day(Date.now());
let reportDay=today, selected=8, view=role==="gerente"?"relatorio":"chamados", current, cart={}, cartId, cartVersion;
let busy=false, loading=false, toastTimer, connectionError="";
let pendingBillIds, billAudio, billSoundEnabled=false;
const active=()=>qr ? current?.mesas?.[0] : current?.mesas?.find(m=>m.numero===selected && m.ativa!==false);
const mode=table=>table.comanda ? table.comanda.conta ? "conta" : "aberta" : "livre";
const tableLabel={livre:"Livre",aberta:"Comanda aberta",conta:"Conta solicitada"};
const brand=(onRed=false)=>`<a class="brand" href="${safe(home()+(route.has("demo")?"?demo=1":""))}"><img src="./brand/${onRed?"logo-branca.svg":"logo.svg"}" width="475" height="102" alt="COMANDASS"></a>`;
const pill=(text,kind="")=>`<span class="pill ${kind}">${safe(text)}</span>`;
const button=(label,action,kind="",attrs="")=>`<button type="button" class="button ${kind}" data-act="${action}" ${attrs}>${safe(label)}</button>`;
function notify(message,error=false) {
  clearTimeout(toastTimer);
  notification.textContent=message;
  notification.hidden=false;
  notification.classList.toggle("error",error);
  toastTimer=setTimeout(()=>{notification.hidden=true;},5600);
}
const billSoundLabel=()=>billSoundEnabled?"Desativar som":"Ativar som";
const alertRole=()=>role==="gerente"||role==="funcionario";
function playBillSound() {
  if (billAudio?.state!=="running") return;
  const start=billAudio.currentTime+.02;
  [659,880].forEach((frequency,index)=>{
    const note=billAudio.createOscillator(), volume=billAudio.createGain();
    const time=start+index*.16;
    note.frequency.value=frequency;
    volume.gain.setValueAtTime(.001,time);
    volume.gain.exponentialRampToValueAtTime(.18,time+.025);
    volume.gain.exponentialRampToValueAtTime(.001,time+.21);
    note.connect(volume).connect(billAudio.destination);
    note.start(time);
    note.stop(time+.22);
  });
}
async function toggleBillSound() {
  if (billSoundEnabled) {
    billSoundEnabled=false;
    notify("Som dos chamados desativado.");
  } else {
    const Audio=window.AudioContext||window.webkitAudioContext;
    if (!Audio) throw new Error("Este navegador não oferece som para os avisos.");
    billAudio ||= new Audio();
    await billAudio.resume();
    if (!current || !session()) return;
    billSoundEnabled=true;
    playBillSound();
    notify("Som ativado para chamados de garçom e pedidos de conta.");
  }
  const control=root.querySelector('[data-act="som-conta"]');
  if (control) control.textContent=billSoundLabel();
}
function checkBillRequests(mesas) {
  const pending=[...mesas.filter(m=>m.comanda?.conta).map(m=>({key:"conta-"+m.comanda.id,text:`Mesa ${m.numero} pediu a conta`})),
    ...mesas.filter(m=>m.chamado).map(m=>({key:"chamado-"+m.numero+"-"+m.chamado,text:`Mesa ${m.numero} chamou o garçom`}))];
  const newRequests=pendingBillIds?pending.filter(p=>!pendingBillIds.has(p.key)):[];
  pendingBillIds=new Set(pending.map(p=>p.key));
  if (!newRequests.length) return;
  if (billSoundEnabled) playBillSound();
  notify(newRequests.map(p=>p.text).join(" · ")+".");
}
function showModal(html) {
  modal.innerHTML=html;
  if (!modal.open) modal.showModal();
}
function productImage(item) {
  const photo=productPhoto(productPhotos(item)[0]);
  return photo ? `<button type="button" class="product-photo" data-act="foto" data-id="${safe(item.id)}" aria-label="Ver foto de ${safe(item.nome)}">
    <img src="${safe(photo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">
    <span aria-hidden="true">Ver foto</span></button>` : `<div class="product-placeholder" aria-hidden="true"></div>`;
}
function menuHtml(blocked,browseOnly=false) {
  const available=current.menu.filter(item=>item.ativo!==false);
  const groups=[...new Set(available.map(item=>item.grupo))];
  if (!groups.length) return '<p class="muted">Nenhum produto disponível no momento.</p>';
  return groups.map(group=>`<section class="menu-section"><h3>${safe(group)}</h3><div class="menu-cards">${available.filter(item=>item.grupo===group).map(item=>{
    const qty=cart[item.id]??0;
    const disabled=blocked||qty>=15?"disabled":"";
    return `<article class="product-card">${productImage(item)}
      <div class="product-body"><h4>${safe(item.nome)}</h4><p>${safe(item.desc)}</p><strong class="money">${money(item.preco)}</strong>
      ${browseOnly?"":`<div class="qty">${qty?button("−","menos","",`data-id="${safe(item.id)}" aria-label="Remover ${safe(item.nome)}"`) + `<strong>${qty}</strong>`:""}
      ${button(qty?"+":"Adicionar","mais",qty?"add":"add start-add",`data-id="${safe(item.id)}" aria-label="Adicionar ${safe(item.nome)}" ${disabled}`)}</div>`}</div></article>`;
  }).join("")}</div></section>`).join("");
}
function manageMenu() {
  return `<section class="menu-admin"><div class="menu-cards">
    ${current.menu.map(item=>`<article class="product-card">${productImage(item)}<div class="product-body">
      <div class="product-meta"><span>${safe(item.grupo)}</span>${item.ativo===false?pill("Indisponível"):""}</div>
      <h4>${safe(item.nome)}</h4><p>${safe(item.desc)}</p><strong class="money">${money(item.preco)}</strong>
      <div class="product-actions">${button("Editar","editar-produto","alt",`data-id="${safe(item.id)}" aria-label="Editar ${safe(item.nome)}"`)}
      ${button("Excluir","excluir-produto","alt",`data-id="${safe(item.id)}" aria-label="Excluir ${safe(item.nome)}"`)}</div></div></article>`).join("")}
    </div>${current.menu.length?"":'<p class="muted">Adicione um produto para começar.</p>'}</section>`;
}
const editPrice=value=>value==null?"":(value/100).toFixed(2).replace(".",",");
let previewUrls=[];
function clearPhotoPreviews() {
  previewUrls.forEach(src=>URL.revokeObjectURL(src));
  previewUrls=[];
}
modal.addEventListener("close",clearPhotoPreviews);
function editProduct(item) {
  const photos=productPhotos(item);
  showModal(`<form data-form="produto" data-id="${safe(item?.id)}"><h2>${item?"Editar produto":"Novo produto"}</h2>
    <div class="product-form">
    <div class="product-photos" aria-label="Fotos atuais">${photos.map((photo,index)=>`<label class="product-thumb">
      <img src="${safe(productPhoto(photo))}" alt="Foto ${index+1} do produto"><span><input name="remover" type="checkbox" value="${index}"> Remover</span></label>`).join("")}</div>
    <label class="field">Adicionar fotos<input name="arquivo" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>
    <p class="note">Até ${photoLimit} fotos. A primeira aparece no cardápio.</p>
    <div id="product-new-photos" class="product-photos"></div></div>
    <label class="field">Nome<input name="nome" value="${safe(item?.nome)}" minlength="2" maxlength="80" required></label>
    <label class="field">Descrição<textarea name="desc" minlength="2" maxlength="220" rows="2" required>${safe(item?.desc)}</textarea></label>
    <label class="field">Categoria<input name="grupo" list="product-groups" value="${safe(item?.grupo)}" minlength="2" maxlength="40" required></label>
    <datalist id="product-groups">${[...new Set(current.menu.map(p=>p.grupo))].map(group=>`<option value="${safe(group)}"></option>`).join("")}</datalist>
    <div class="product-price-fields"><label class="field">Preço (R$)<input name="preco" inputmode="decimal" maxlength="12" value="${editPrice(item?.preco)}" placeholder="Ex.: 9,00" required></label>
    <label class="field">Custo (R$) <small>Opcional</small><input name="custo" inputmode="decimal" maxlength="12" value="${editPrice(item?.custo)}"></label></div>
    <label class="check-field"><input name="ativo" type="checkbox" ${item?.ativo===false?"":"checked"}>Disponível no cardápio</label>
    ${modalFooter("Salvar produto")}</form>`);
}
function openProductGallery(item,index=0) {
  const photos=productPhotos(item), photo=productPhoto(photos[index]);
  if(!photo)return;
  const nav=(label,i)=>button(label,"foto","alt",`data-id="${safe(item.id)}" data-index="${i}" ${i<0||i>=photos.length?"disabled":""}`);
  showModal(`<h2>${safe(item.nome)}</h2><img class="full-photo" src="${safe(photo)}" alt="${safe(item.nome)}" referrerpolicy="no-referrer">
    <p class="muted">${safe(item.desc)}</p><div class="primary-links">
    ${photos.length>1?nav("Anterior",index-1)+`<span class="note" role="status">Foto ${index+1} de ${photos.length}</span>`+nav("Próxima",index+1):""}
    ${button("Voltar","dispensar","alt")}</div>`);
}
const billLines=orders=>Object.values(orders.flatMap(order=>order.itens).reduce((lines,item)=>{
  const id=item.id+"-"+item.preco;
  lines[id] = lines[id] ? {...lines[id],qtd:lines[id].qtd+item.qtd} : {...item};
  return lines;
},{}));
function linesHtml(items) {
  return items.map(item=>`<div class="line"><span>${item.qtd} × ${safe(item.nome)}</span><strong>${money(item.qtd*item.preco)}</strong></div>`).join("");
}
function cartHtml(table) {
  const items=orderItems(current.menu,cart);
  if (!items.length) return "";
  return `<section class="panel"><div class="panel-title"><h2>Pedido a enviar</h2></div>${linesHtml(items)}
    <div class="line total"><span>Subtotal</span><span>${money(sum([{itens:items}]))}</span></div>
    <div class="summary-actions">${button("Enviar pedido","enviar","",`${table.comanda?.conta?"disabled":""}`)}</div></section>`;
}
function orderHtml(order, table, kitchen=false) {
  const estimate=order.status==="preparo" && order.minutos ? ` · previsão de ${order.minutos} min a partir das ${time(order.confirmado)}` : "";
  return `<article class="${kitchen?"panel ":""}order"><div class="order-head"><h3>${kitchen?"Mesa "+table.numero:"Pedido às "+time(order.criado)}</h3>${pill(stage[order.status],order.status)}</div>
    <p class="muted">${kitchen?time(order.criado)+" · ":""}${!qr?safe(order.origem):""}${estimate ? safe(estimate.replace(/^ · /,qr?"":" · ")) : ""}</p>
    <p>${order.itens.map(item=>item.qtd+" × "+safe(item.nome)).join(" · ")}</p>
    ${kitchen && order.status==="novo" ? `<form data-form="confirmar" data-mesa="${table.numero}" data-id="${safe(order.id)}"><label class="field">Previsão (min)<input type="number" name="minutos" min="1" max="180" value="15" required></label><button class="button small">Confirmar</button></form>` : ""}
    ${kitchen && order.status==="preparo" ? button("Marcar como pronto","pronto","small alt",`data-mesa="${table.numero}" data-id="${safe(order.id)}"`) : ""}</article>`;
}
function paymentSummary(check) {
  if (!check.conta) return "";
  const {metodo,valor}=check.conta;
  const change=metodo==="dinheiro"?` · cliente entrega ${money(valor)} · troco ${money(valor-sum(check.pedidos))}`:"";
  const help=metodo==="credito"||metodo==="debito"?"Levar a maquininha":metodo==="pix"?"Atender para receber via Pix":"Levar o troco à mesa";
  return `<div class="notice"><strong>${safe(payments[metodo])}</strong>${safe(change)}<br>${qr?"A equipe recebeu a solicitação.":help}</div>`;
}
function checkHtml(table) {
  const bill=table.comanda;
  if (!bill) return `<section class="panel"><div class="panel-title"><h2>Comanda</h2>${pill("Livre")}</div><p class="muted">${qr?"Os pedidos lançados pelo garçom aparecem aqui.":"Os pedidos desta mesa aparecem aqui."}</p></section>`;
  const allReady=bill.pedidos.every(p=>p.status==="pronto");
  return `<section class="panel"><div class="panel-title"><h2>Comanda</h2>${pill(tableLabel[mode(table)],mode(table))}</div>
    ${linesHtml(billLines(bill.pedidos))}<div class="line total"><span>Total</span><span>${money(sum(bill.pedidos))}</span></div>
    ${paymentSummary(bill)}${bill.pedidos.map(p=>orderHtml(p,table)).join("")}
    <div class="summary-actions">${bill.conta || qr ? "" : button("Pedir a conta","conta","alt")}
    ${!qr?button("Imprimir resumo","resumo","alt"):""}
    ${role==="gerente" && bill.conta ? button("Confirmar recebimento","fechar","",allReady?"":"disabled"):""}</div>
    ${role==="gerente" && bill.conta && !allReady?`<p class="note">Marque os pedidos como prontos na cozinha para liberar o fechamento.</p>`:""}</section>`;
}
const sinceText=stamp=>"às "+time(stamp);
function serviceBar(table) {
  const bill=table.comanda;
  const call=table.chamado
    ? `<button type="button" class="button service-call waiting" disabled>Garçom a caminho</button>`
    : button("Chamar garçom","chamar","service-call");
  const billButton=bill?.conta
    ? `<button type="button" class="button alt" disabled>Conta solicitada</button>`
    : button("Pedir a conta","conta","alt",bill?"":'disabled title="A conta fica disponível depois do primeiro pedido."');
  const status=table.chamado?`<p class="note" role="status">Chamado enviado ${sinceText(table.chamado)}. Aguarde na mesa.</p>`
    : bill?.conta?`<p class="note" role="status">A equipe recebeu o pedido de conta.</p>`
    : `<p class="note">Escolha no cardápio e chame o garçom para fazer o pedido.</p>`;
  return `<section class="panel service-bar" aria-label="Atendimento"><div class="service-actions">${call}${billButton}</div>${status}</section>`;
}
function customer() {
  const table=active();
  root.innerHTML=`<div class="customer"><header>${brand()}</header>
    <section class="customer-hero">${pill("Mesa "+table.numero)}<h1>Cardápio</h1><p>${safe(current.loja_nome||"Restaurante piloto")}</p></section>
    ${serviceBar(table)}
    <section class="panel">${menuHtml(true,true)}</section><div class="customer-bottom">${checkHtml(table)}</div></div>`;
}
function tables() {
  const table=active();
  const manage=role==="gerente"?button("Gerenciar mesas","gerenciar-mesas","small alt"):"";
  if (!table) return `<section class="panel"><div class="panel-title"><h2>Nenhuma mesa ativa</h2>${manage}</div></section>`;
  return `<div class="split"><div class="stack"><section class="panel"><div class="panel-title"><h2>Selecionar mesa</h2>${manage}</div>
      <div class="table-grid">${current.mesas.filter(t=>t.ativa!==false).map(t=>`<button type="button" data-act="mesa" data-mesa="${t.numero}" class="table-tile ${mode(t)}${t.chamado?" chamando":""}" aria-pressed="${t.numero===selected}"><strong>Mesa ${t.numero}</strong><span>${t.chamado?"Chamando garçom":tableLabel[mode(t)]}</span></button>`).join("")}</div></section>
      <section class="panel"><div class="panel-title"><h2>Cardápio · Mesa ${table.numero}</h2>${button("QR da mesa","qr","small alt")}</div>
      ${menuHtml(Boolean(table.comanda?.conta))}</section></div><aside class="stack checkout" aria-label="Pedidos da mesa">${cartHtml(table)}${checkHtml(table)}</aside></div>`;
}
function calls() {
  const tablesInUse=current.mesas.filter(t=>t.ativa!==false);
  const waiting=tablesInUse.filter(t=>t.chamado||t.comanda?.conta)
    .sort((a,b)=>(a.chamado||a.comanda.conta.horario).localeCompare(b.chamado||b.comanda.conta.horario));
  const open=tablesInUse.filter(t=>t.comanda);
  const callCard=t=>`<article class="panel call-card"><div class="order-head"><h3>Mesa ${t.numero}</h3>${t.comanda?.conta?pill("Pediu a conta","conta"):""}</div>
    ${t.chamado?`<p><strong>Chamou o garçom</strong> ${sinceText(t.chamado)}</p>`:""}
    ${t.comanda?.conta?`<p>${safe(payments[t.comanda.conta.metodo])} · ${money(sum(t.comanda.pedidos))}${t.comanda.conta.metodo==="dinheiro"?" · troco "+money(t.comanda.conta.valor-sum(t.comanda.pedidos)):""}</p>`:""}
    <div class="primary-links">${t.chamado?button("Atendido","atender","small",`data-mesa="${t.numero}"`):""}${button(t.comanda?"Ver comanda":"Lançar pedido","abrir-mesa","small alt",`data-mesa="${t.numero}"`)}</div></article>`;
  const ready=o=>o.status==="pronto";
  const tabCard=t=>{
    const orders=t.comanda.pedidos, pending=orders.filter(o=>!ready(o)).length;
    return `<article class="panel tab-card"><div class="panel-title"><h3>Mesa ${t.numero}</h3>${pill(t.chamado?"Chamando garçom":tableLabel[mode(t)],t.chamado?"conta":mode(t))}</div>
    <p class="muted">Aberta às ${time(t.comanda.abertura)} · ${orders.length} ${orders.length===1?"pedido":"pedidos"}${pending?` · ${pending} na cozinha`:""}</p>
    ${linesHtml(billLines(orders))}<div class="line total"><span>Total</span><span>${money(sum(orders))}</span></div>
    <div class="primary-links">${button("Ver comanda","abrir-mesa","small alt",`data-mesa="${t.numero}"`)}</div></article>`;
  };
  return `<section class="stack"><div class="panel-title"><h2>Atender agora</h2>${pill(waiting.length,waiting.length?"conta":"")}</div>
    ${waiting.length?`<div class="calls-grid">${waiting.map(callCard).join("")}</div>`:`<div class="panel muted">Nenhuma mesa chamando agora.</div>`}</section>
    <section class="stack calls-tabs"><div class="panel-title"><h2>Comandas abertas</h2>${pill(open.length)}</div>
    ${open.length?`<div class="calls-grid">${open.map(tabCard).join("")}</div>`:`<div class="panel muted">Nenhuma comanda aberta.</div>`}</section>`;
}
function manageTables() {
  showModal(`<h2>Gerenciar mesas</h2><div class="managed-tables">${current.mesas.map(table=>`<div class="line"><span>Mesa ${table.numero} · ${table.ativa===false?"Desativada":tableLabel[mode(table)]}</span>
    ${button(table.ativa===false?"Ativar":"Desativar","alternar-mesa","small alt",`data-mesa="${table.numero}" ${table.comanda?"disabled":""}`)}</div>`).join("")}</div>
    <form data-form="nova-mesa"><label class="field">Número da nova mesa<input name="numero" type="number" min="1" max="999" required></label>${modalFooter("Cadastrar mesa")}</form>`);
}
function kitchen() {
  const orders=current.mesas.flatMap(t=>(t.comanda?.pedidos||[]).map(o=>({o,t}))).sort((a,b)=>a.o.criado.localeCompare(b.o.criado));
  const states={novo:"A confirmar",preparo:"Em preparo",pronto:"Já saíram"};
  return `<div class="kitchen-grid">${Object.entries(states).map(([status,title])=>{
    const matching=orders.filter(({o})=>o.status===status);
    return `<section class="stack"><div class="panel-title"><h2>${title}</h2>${pill(matching.length,status)}</div>
    ${matching.length?matching.map(({o,t})=>orderHtml(o,t,true)).join(""):`<div class="panel muted">Nenhum pedido.</div>`}</section>`;
  }).join("")}</div>`;
}
function report() {
  const previous=day(Date.parse(reportDay+"T12:00:00-03:00")-86400000);
  const closed=current.historico.filter(c=>day(c.fechamento)===reportDay);
  const allOrders=[...current.historico,...current.mesas.map(m=>m.comanda).filter(Boolean)].flatMap(c=>c.pedidos);
  const todayOrders=allOrders.filter(o=>day(o.criado)===reportDay);
  const yesterdayOrders=allOrders.filter(o=>day(o.criado)===previous);
  const countByHour=orders=>Array.from({length:24},(_,h)=>orders.filter(o=>Number(hourIndex.format(new Date(o.criado)))===h).length);
  const thisHour=countByHour(todayOrders), priorHour=countByHour(yesterdayOrders);
  const ceiling=Math.max(1,...thisHour,...priorHour);
  const occupied=current.mesas.filter(m=>m.comanda).length, pending=current.mesas.filter(m=>m.comanda?.conta).length;
  const revenue=closed.reduce((total,c)=>total+c.total,0);
  const sold=closed.flatMap(c=>c.pedidos).flatMap(p=>p.itens);
  const margin=sold.length && sold.every(i=>Number.isInteger(i.custo)) ? revenue-sold.reduce((total,i)=>total+i.custo*i.qtd,0) : null;
  const cooked=allOrders.filter(p=>p.pronto && day(p.pronto)===reportDay);
  const ranking=Object.entries(cooked.flatMap(p=>p.itens).reduce((counts,i)=>({...counts,[i.nome]:(counts[i.nome]||0)+i.qtd}),{})).sort((a,b)=>b[1]-a[1]);
  const stats=[
    ["Total recebido",money(revenue),closed.length+" comandas fechadas"],
    ["Margem bruta",margin===null?"—":money(margin),margin===null?"Aparece com custos cadastrados":"Receita menos custo dos itens"],
    ["Mesas em uso",occupied+" / "+current.mesas.length,pending+" com conta solicitada agora"]
  ];
  return `<div class="metrics">${stats.map(([label,value,detail])=>`<section class="panel metric"><span>${label}</span><strong>${value}</strong><span>${detail}</span></section>`).join("")}</div>
    <div class="report-grid"><section class="panel"><div class="panel-title"><h2>Pedidos por hora</h2>${pill(todayOrders.length+" pedidos")}</div>
    <p class="note">Dia selecionado em vermelho · dia anterior em laranja</p>
    <div class="chart" role="img" aria-label="${thisHour.map((n,i)=>`${i}h: ${n} pedidos, dia anterior: ${priorHour[i]}`).join("; ")}">${thisHour.map((n,i)=>`<div class="chart-slot" title="${i}h · ${n} no dia / ${priorHour[i]} no anterior"><span class="chart-bar previous" style="height:${100*priorHour[i]/ceiling}%"></span><span class="chart-bar" style="height:${100*n/ceiling}%"></span></div>`).join("")}</div>
    <div class="chart-labels"><span>00h</span><span>06h</span><span>12h</span><span>18h</span><span>23h</span></div></section>
    <section class="panel"><div class="panel-title"><h2>Mais pedidos</h2>${pill("Pedidos prontos")}</div><div class="ranking">
    ${ranking.length ? ranking.slice(0,6).map(([name,total])=>`<div><div class="line"><span>${safe(name)}</span><strong>${total}</strong></div><div class="rank-bar"><i style="width:${100*total/ranking[0][1]}%"></i></div></div>`).join("") : `<p class="muted">Nenhum prato ficou pronto neste dia.</p>`}</div></section>
    <section class="panel"><div class="panel-title"><h2>Formas de pagamento</h2></div>${Object.entries(payments).map(([key,title])=>`<div class="line"><span>${title}</span><strong>${money(closed.filter(c=>c.pagamento===key).reduce((t,c)=>t+c.total,0))}</strong></div>`).join("")}</section>
    <section class="panel"><div class="panel-title"><h2>Comandas fechadas</h2></div><div class="table-scroll">${closed.length?`<table><thead><tr><th>Mesa</th><th>Hora</th><th>Forma</th><th>Total</th><th></th></tr></thead><tbody>${closed.map(c=>`<tr><td>${c.mesa}</td><td>${time(c.fechamento)}</td><td>${safe(payments[c.pagamento])}</td><td>${money(c.total)}</td><td>${button("Ver","historico","small alt",`data-id="${safe(c.id)}" aria-label="Ver comanda da mesa ${c.mesa} às ${time(c.fechamento)}"`)}</td></tr>`).join("")}</tbody></table>`:`<p class="muted">Nenhuma comanda encerrada neste dia.</p>`}</div></section></div>`;
}
function staff() {
  const labels={chamados:"Chamados",mesas:"Mesas",cozinha:"Cozinha",relatorio:"Visão geral",cardapio:"Cardápio"};
  const subtitles={chamados:"Mesas chamando o garçom ou pedindo a conta, e o que está em cada comanda.",mesas:"Selecione a mesa para lançar pedidos e conferir a comanda.",cozinha:"Confirme o pedido, informe a previsão e acompanhe o preparo.",relatorio:"Vendas registradas, movimento do salão e comandas fechadas.",cardapio:"Produtos e preços do cardápio da casa."};
  const pages=role==="gerente"?["relatorio","chamados","mesas","cozinha","cardapio"]:["chamados","mesas","cozinha"];
  root.innerHTML=`<div class="shell"><aside class="sidebar">${brand(true)}<nav class="sidenav" aria-label="Painel">${pages.map(page=>`<button type="button" data-act="nav" data-view="${page}" ${page===view?'aria-current="page"':""}>${labels[page]}</button>`).join("")}</nav>
    <div class="side-user"><span>${safe(current.nome)}</span><button type="button" data-act="sair">Sair</button></div></aside>
    <section class="workspace"><div class="topline"><span>${role==="gerente"?"Gerente e caixa":"Área do funcionário"}</span><div class="staff-status">${connectionError?`<span role="status">${safe(connectionError)}</span>`:`<span>${safe(current.loja_nome||"Restaurante piloto")}</span>`}${alertRole()?button(billSoundLabel(),"som-conta","small alt",'title="Som para chamados de garçom e pedidos de conta"'):""}</div></div>
    <header class="heading"><div><h1>${labels[view]}</h1><p>${subtitles[view]}</p></div>${view==="relatorio"?`<label class="field">Data <input type="date" id="report-day" value="${reportDay}" max="${today}"></label>`:view==="cardapio"?`<div class="primary-links">${button("Lançar pedido","nav","alt",'data-view="mesas"')}${button("Novo produto","novo-produto")}</div>`:""}</header>
    ${view==="chamados"?calls():view==="mesas"?tables():view==="cozinha"?kitchen():view==="cardapio"?manageMenu():report()}</section></div>`;
}
function render() {
  if (qr && current) customer();
  else if (!role && !qr) route.has("acesso") ? accessSelection() : landing();
  else if (role && !session()) login();
  else if (current && role==="operador")operatorPanel();
  else if (current) staff();
}
async function reload(force=false) {
  if (loading || (!qr && (!role || !session()))) return;
  loading=true;
  try {
    const fresh=role==="operador"&&!qr?await rpc("lojas",{dados:{mes:billMonth}}):await rpc("estado",{qr});
    if (!qr && fresh.role!==role) throw new Error("A conta pertence a outra área.");
    if (!qr && alertRole()) checkBillRequests(fresh.mesas);
    if(!qr && role!=="operador" && !fresh.mesas.some(m=>m.numero===selected&&m.ativa!==false))selected=fresh.mesas.find(m=>m.ativa!==false)?.numero;
    const newTable=qr?fresh.mesas[0]:fresh.mesas?.find(m=>m.numero===selected);
    if (cartVersion && newTable?.versao!==cartVersion && Object.keys(cart).length) {
      cart={};cartId=null;cartVersion=null;
      notify("A mesa abriu uma nova comanda. Confira antes de montar outro pedido.");
    }
    if (force || connectionError || JSON.stringify(fresh)!==JSON.stringify(current)) {
      if (!force && (modal.open || document.activeElement?.matches("input,select,button[data-act='mais'],button[data-act='menos']"))) return;
      const unavailable=Object.keys(cart).filter(id=>!fresh.menu.some(item=>item.id===id && item.ativo!==false));
      if (unavailable.length) {
        unavailable.forEach(id=>delete cart[id]);
        cartId=null;
        notify("Um produto saiu do cardápio e foi removido do carrinho.");
      }
      connectionError="";
      current=fresh;
      render();
    }
  } catch(error) {
    if ((error.status===401 || error.status===403) && !qr) {
      pendingBillIds=undefined;billSoundEnabled=false;
      clearSession();current=null;render();notify(error.status===403?error.message:"Entre novamente para continuar.",true);
    } else if (current) {
      if (!connectionError) {connectionError="Conexão interrompida. Exibindo dados anteriores.";notify(connectionError,true);}
    } else {
      root.innerHTML=`<section class="center">${brand()}<div class="entry"><h2>Não foi possível abrir</h2><p>${safe(error.message)}</p>${button("Tentar novamente","recarregar","alt")}</div></section>`;
    }
  } finally { loading=false; }
}
const modalFooter=(label)=>`<div class="primary-links no-print"><button class="button">${label}</button>${button("Voltar","dispensar","alt")}</div>`;
const paymentSelect=(initial="")=>`<label class="field">Forma de pagamento<select name="metodo" required><option value="">Escolha uma opção</option>${Object.entries(payments).map(([key,label])=>`<option value="${key}" ${key===initial?"selected":""}>${label}</option>`).join("")}</select></label>`;
function openBill(table) {
  const total=sum(table.comanda.pedidos);
  showModal(`<form data-form="conta"><h2>Pedir a conta · Mesa ${table.numero}</h2><p>Total de <strong>${money(total)}</strong>. A equipe recebe sua escolha para atender na mesa.</p>
    ${paymentSelect()}<label class="field" id="cash-field" hidden>Valor que você vai entregar (R$)<input name="valor" inputmode="decimal" maxlength="12" placeholder="Ex.: 50,00" disabled></label><p class="note" id="cash-change"></p>${modalFooter("Solicitar a conta")}</form>`);
}
function readCash(raw) {
  const text=String(raw??"").trim();
  if (!/^\d{1,7}(?:[,.]\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text.replace(",","."))*100);
}
function updateCash(form) {
  const show=form.metodo.value==="dinheiro";
  const field=modal.querySelector("#cash-field"), val=form.elements.valor;
  field.hidden=!show;val.disabled=!show;val.required=show;
  const amount=readCash(val.value), total=sum(active().comanda.pedidos);
  modal.querySelector("#cash-change").textContent=show && amount!==null ? amount>=total ? "Troco: "+money(amount-total) : "O valor é menor que o total." : "";
}
function receipt(table,closed) {
  const bill=table.comanda;
  showModal(`<h2>Resumo da mesa ${table.numero}</h2><p>Sem valor fiscal</p>
    ${linesHtml(billLines(bill.pedidos))}<div class="line total"><span>Total</span><span>${money(sum(bill.pedidos))}</span></div>
    ${closed?`<p>Recebido em ${safe(payments[bill.pagamento])} · ${time(bill.fechamento)}</p>`:paymentSummary(bill)}
    <div class="primary-links no-print">${button("Imprimir","imprimir")}${button("Voltar","dispensar","alt")}</div>`);
}
async function runAction(action,table,data,message,version=table.versao) {
  await rpc(action,{mesa:table.numero,qr,versao:version,dados:data});
  if (modal.open) modal.close();
  if (action==="pedido"){cart={};cartId=null;cartVersion=null;}
  notify(message);
  await reload(true);
}
root.addEventListener("change",event=>{
  if(event.target.id==="report-day" && event.target.value){reportDay=event.target.value;render();}
  if(event.target.id==="bill-month" && event.target.value){billMonth=event.target.value;reload(true);}
});
document.addEventListener("input",event=>{
  const form=event.target.closest('form[data-form="conta"]');
  if(form) updateCash(form);
});
document.addEventListener("change",event=>{
  const form=event.target.closest('form[data-form="conta"]');
  if(form) updateCash(form);
  const productForm=event.target.closest('form[data-form="produto"]');
  if (productForm && event.target.name==="arquivo") {
    clearPhotoPreviews();
    const files=[...productForm.elements.arquivo.files];
    if(files.length>photoLimit) {
      productForm.elements.arquivo.value="";
      notify("Selecione até "+photoLimit+" fotos por produto.",true);
    } else previewUrls=files.map(file=>URL.createObjectURL(file));
    modal.querySelector("#product-new-photos").innerHTML=previewUrls.map((src,index)=>
      `<div class="product-thumb"><img src="${safe(src)}" alt="Prévia da nova foto ${index+1}"></div>`).join("");
  }
});
document.addEventListener("submit",async event=>{
  const form=event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();
  if (busy) return;
  busy=true;
  const submitter=event.submitter;
  if (submitter) submitter.disabled=true;
  const data=Object.fromEntries(new FormData(form));
  authFeedback(form,"");
  try {
    if (form.dataset.form==="login") {
      const nextShop=await signIn(role,data.email,data.senha);
      if(nextShop)location.replace(url("painel",role,nextShop));
      else await reload(true);
    }
    if(form.dataset.form==="criar-acesso"){
      await signUp(data.email,data.senha);
      modal.close();
      const loginForm=root.querySelector('form[data-form="login"]');
      loginForm.elements.email.value=data.email;
      loginForm.elements.senha.focus();
      authFeedback(loginForm,"Confira sua caixa de entrada e confirme o e-mail pelo link. Depois, volte para entrar.",false);
    }
    if(["loja","autorizar-acesso","mensalidade"].includes(form.dataset.form))await submitOperator(form.dataset.form,form,data);
    if(form.dataset.form==="nova-mesa"){
      const numero=Number(data.numero);
      if(!Number.isInteger(numero)||numero<1||numero>999)throw new Error("Informe o número da mesa de 1 a 999.");
      await rpc("salvar-mesa",{mesa:numero});
      modal.close();selected=numero;cart={};cartId=null;cartVersion=null;
      await reload(true);notify("Mesa cadastrada. O QR está pronto no painel.");
    }
    if (form.dataset.form==="conta") {
      const amount=data.metodo==="dinheiro"?readCash(data.valor):null;
      if (data.metodo==="dinheiro" && amount===null) throw new Error("Digite o valor em formato como 50,00.");
      await runAction("conta",active(),{metodo:data.metodo,valor:amount},"A equipe recebeu o pedido de conta.");
    }
    if (form.dataset.form==="confirmar") {
      const table=current.mesas.find(m=>m.numero===Number(form.dataset.mesa));
      await runAction("confirmar",table,{id:form.dataset.id,minutos:Number(data.minutos)},"Pedido confirmado.");
    }
    if (form.dataset.form==="fechar") await runAction("fechar",active(),{metodo:data.metodo},"Comanda encerrada e recebimento registrado.");
    if (form.dataset.form==="produto") {
      const existing=current.menu.find(item=>item.id===form.dataset.id);
      const preco=readCash(data.preco), custo=data.custo.trim()?readCash(data.custo):null;
      const text={nome:data.nome.trim(),desc:data.desc.trim(),grupo:data.grupo.trim()};
      if (Object.values(text).some(value=>value.length<2)) throw new Error("Informe o nome, a descrição e a categoria.");
      if (preco===null || preco<=0 || preco>99999999) throw new Error("Informe um preço válido.");
      if (data.custo.trim() && (custo===null || custo>99999999)) throw new Error("Informe um custo válido ou deixe em branco.");
      const remove=new Set([...form.querySelectorAll('[name="remover"]:checked')].map(input=>Number(input.value)));
      const keep=productPhotos(existing).filter((_,index)=>!remove.has(index));
      const files=[...form.elements.arquivo.files];
      if(keep.length+files.length>photoLimit) throw new Error("O produto aceita até "+photoLimit+" fotos. Remova uma foto antes de adicionar outra.");
      const fotos=[...keep,...await Promise.all(files.map(uploadProductPhoto))];
      await rpc("salvar-produto",{dados:{...text,id:existing?.id??null,preco,custo,fotos,ativo:data.ativo==="on"}});
      modal.close();
      await reload(true);
      notify(existing?"Produto atualizado.":"Produto cadastrado.");
    }
    if (form.dataset.form==="excluir-produto") {
      await rpc("excluir-produto",{dados:{id:form.dataset.id}});
      modal.close();
      await reload(true);
      notify("Produto excluído do cardápio.");
    }
  } catch(error){
    if (!authFeedback(form,authMessage(error))) notify(error.message,true);
  } finally {
    if(submitter) submitter.disabled=false;
    busy=false;
  }
});
document.addEventListener("click",async event=>{
  const element=event.target.closest("[data-act]");
  if(!element || busy)return;
  const {act,id,mesa,view:nextView}=element.dataset;
  busy=true;
  try {
    if(act==="demo-login"){await signIn(role);await reload(true);}
    if(act==="criar-acesso")openSignup(root.querySelector('form[data-form="login"]')?.elements.email.value);
    if(act==="mostrar-senha")togglePassword(element);
    if(role==="operador"){
      const store=current?.lojas.find(l=>l.slug===element.dataset.slug);
      if(act==="nova-loja")editStore();
      if(act==="editar-loja" && store)editStore(store);
      if(act==="acessos-loja" && store)openStoreAccess(store);
      if(["registrar-mensalidade","reabrir-mensalidade"].includes(act)&&store)paymentDialog(store,act);
    }
    if(act==="gerenciar-mesas"&&role==="gerente")manageTables();
    if(act==="alternar-mesa"&&role==="gerente"){
      const table=current.mesas.find(m=>m.numero===Number(mesa));
      await rpc(act,{mesa:table.numero,versao:table.versao});
      modal.close();await reload(true);manageTables();
    }
    if(act==="sair"){await signOut();location.assign(home()+(route.has("demo")?"?demo=1":""));}
    if(act==="cookies")showModal(`<h2>Privacidade e cookies</h2><p>A COMANDASS usa cookies essenciais para manter o login. Eles são enviados apenas ao site por HTTPS e saem deste navegador quando você encerra a sessão.</p>
      <p>O cardápio por QR Code pode ser visto sem login. Esta versão não usa cookies de publicidade ou análise de visita.</p>
      <div class="primary-links">${button("Fechar","dispensar","alt")}</div>`);
    if(act==="recarregar")await reload(true);
    if(act==="som-conta" && !qr && alertRole())await toggleBillSound();
    if(act==="nav"){view=nextView;render();}
    if(act==="novo-produto" && role==="gerente")editProduct();
    if(act==="editar-produto" && role==="gerente")editProduct(current.menu.find(item=>item.id===id));
    if(act==="excluir-produto" && role==="gerente"){
      const item=current.menu.find(product=>product.id===id);
      if(item)showModal(`<form data-form="excluir-produto" data-id="${safe(item.id)}"><h2>Excluir ${safe(item.nome)}?</h2>
        <p>O produto sai do cardápio. As comandas que já têm esse item continuam com o preço registrado.</p>${modalFooter("Excluir produto")}</form>`);
    }
    if(act==="foto"){
      const item=current.menu.find(product=>product.id===id);
      if(item)openProductGallery(item,Number(element.dataset.index??0));
    }
    if(act==="mesa"){
      if(selected!==Number(mesa)){cart={};cartId=null;cartVersion=null;}
      selected=Number(mesa);render();
    }
    if(act==="mais" || act==="menos"){
      const total=(cart[id]||0)+(act==="mais"?1:-1);
      if(total>0)cart[id]=total;else delete cart[id];
      cartId=null;cartVersion=active().versao;
      const label=element.getAttribute("aria-label");
      render();
      [...root.querySelectorAll("button[aria-label]")].find(b=>b.getAttribute("aria-label")===label)?.focus({preventScroll:true});
    }
    if(act==="enviar"){
      cartId ||= uuid();
      const precos=Object.fromEntries(orderItems(current.menu,cart).map(item=>[item.id,item.preco]));
      await runAction("pedido",active(),{id:cartId,itens:cart,precos},"Pedido enviado à cozinha.",cartVersion);
    }
    if(act==="conta")openBill(active());
    if(act==="chamar" && qr){
      await rpc("chamar",{qr});
      notify("O garçom foi chamado. Aguarde na mesa.");
      await reload(true);
    }
    if(act==="atender" && !qr){
      await rpc("atender",{mesa:Number(mesa)});
      notify(`Chamado da mesa ${mesa} atendido.`);
      await reload(true);
    }
    if(act==="abrir-mesa" && !qr){
      if(selected!==Number(mesa)){cart={};cartId=null;cartVersion=null;}
      selected=Number(mesa);view="mesas";render();
    }
    if(act==="pronto"){
      const table=current.mesas.find(m=>m.numero===Number(mesa));
      await runAction("pronto",table,{id},"Pedido marcado como pronto.");
    }
    if(act==="fechar"){
      const bill=active().comanda;
      showModal(`<form data-form="fechar"><h2>Confirmar recebimento</h2><p>Mesa ${active().numero} · ${money(sum(bill.pedidos))}</p><p class="note">Confirme depois de receber no caixa ou na mesa.</p>${paymentSelect(bill.conta.metodo)}${modalFooter("Recebido · encerrar comanda")}</form>`);
    }
    if(act==="resumo")receipt(active(),false);
    if(act==="historico"){const bill=current.historico.find(c=>c.id===id);receipt({numero:bill.mesa,comanda:bill},true);}
    if(act==="qr"){
      const table=active(), link=new URL(url("mesa",table.token,current.loja||shop),location.href).href;
      const code=qrcode(0,"M");code.addData(link);code.make();
      showModal(`<h2>Mesa ${table.numero}</h2><p>Aponte a câmera para abrir o cardápio.</p><img class="qr-image" alt="QR Code do cardápio da mesa ${table.numero}" src="${safe(code.createDataURL(6,24))}"><p class="qr-link no-print"><a href="${safe(link)}" target="_blank" rel="noopener">Abrir cardápio da mesa</a></p>
      ${!live?`<p class="note no-print">Nesta prévia, as abas do mesmo navegador compartilham os pedidos. Outro aparelho precisa do Supabase conectado para sincronizar com este.</p>`:""}
      <div class="primary-links no-print">${button("Imprimir QR","imprimir")}${button("Voltar","dispensar","alt")}</div>`);
    }
    if(act==="imprimir")window.print();
    if(act==="dispensar")modal.close();
  } catch(error) {
    if (act==="sair") {current=null;render();}
    notify(error.message,true);
    if(act==="enviar")await reload(true);
  } finally {busy=false;}
});
if (!live) document.querySelector("#banner").textContent="Demonstração no navegador · dados de teste";
const loginRoles=["gerente","funcionario","operador"];
async function start() {
  if (qr) {await reload(true);return;}
  if (loginRoles.includes(role)) {
    try {
      const profile = await restoreSession();
      if (profile?.role===role) {await reload(true);return;}
      clearSession();
    } catch (error) {
      if (error.status!==401) notify(error.message,true);
    }
  }
  render();
}
start();
setInterval(()=>{if ((!document.hidden || billSoundEnabled) && !busy) reload();},3000);
window.addEventListener("storage",event=>{if(event.key===dbKey && !live && !busy)reload();});
window.addEventListener("focus",()=>{if(!busy)reload();});
if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("./sw.js").catch(()=>{});
