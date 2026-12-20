"use strict";
const config = window.MESA8_CONFIG ?? {};
const route=new URLSearchParams(location.search);
const roleRoute=route.get("painel");
const live=Boolean(config.enabled !== false && config.url && !route.has("demo") && !/^demo-mesa-[1-8]$/.test(route.get("mesa")??""));
const requestedShop=route.get("loja");
const shop=requestedShop || "piloto";
const payments = {pix:"Pix",credito:"Crédito",debito:"Débito",dinheiro:"Dinheiro"};
const stage = {novo:"Recebido",preparo:"Em preparo",pronto:"Pronto"};
const menuDemo = [
  {fotos:["fotos/batata.webp"],ativo:true,id:"batata",nome:"Batata crocante",desc:"Porção com molho da casa",grupo:"Para compartilhar",preco:2400,custo:960},
  {fotos:["fotos/frango.webp"],ativo:true,id:"frango",nome:"Iscas de frango",desc:"Porção com limão e molho da casa",grupo:"Para compartilhar",preco:3200,custo:1280},
  {fotos:["fotos/sanduiche.webp"],ativo:true,id:"sanduiche",nome:"Sanduíche da casa",desc:"Queijo, alface e molho da casa",grupo:"Para compartilhar",preco:2200,custo:880},
  {fotos:["fotos/suco.webp"],ativo:true,id:"suco",nome:"Suco de laranja",desc:"Copo de 300 ml",grupo:"Bebidas",preco:900,custo:360},
  {fotos:["fotos/agua.webp"],ativo:true,id:"agua",nome:"Água mineral",desc:"Garrafa de 500 ml",grupo:"Bebidas",preco:500,custo:200}
];
const dbKey = "mesa8-demonstracao-v1";
const loginKey="mesa8-sessao-v1-"+shop+"-"+(roleRoute??"");
let liveProfile = null;
const readSession = () => live ? liveProfile : JSON.parse(sessionStorage.getItem(loginKey) || "null");
function clearSession() {
  if (live) liveProfile = null;
  else sessionStorage.removeItem(loginKey);
}
if (live) {
  // As versões anteriores gravavam credenciais neste navegador.
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("mesa8-sessao-v1-") || key.startsWith("mesa8-last-")) localStorage.removeItem(key);
    }
  } catch (error) {
    if (error.name !== "SecurityError") throw error;
  }
}
const currentTs = () => new Date().toISOString();
const uuid = () => crypto.randomUUID?.() ?? [...crypto.getRandomValues(new Uint8Array(16))].map(v=>v.toString(16).padStart(2,"0")).join("").replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/,"$1-$2-$3-$4-$5");
const sum = orders => orders.flatMap(order=>order.itens).reduce((total,item)=>total+item.preco*item.qtd,0);
const orderItems = (menu, selection) => Object.entries(selection).map(([id,qtd])=> {
  const item = menu.find(entry=>entry.id===id);
  if (!item || !Number.isInteger(qtd) || qtd<1 || qtd>15) throw new Error("Confira as quantidades do pedido.");
  return {id,nome:item.nome,qtd,preco:item.preco,custo:item.custo};
});
function demoSeed() {
  const initial = {
    menu:menuDemo, mesas:Array.from({length:8},(_,i)=>({numero:i+1,versao:1,token:"demo-mesa-"+(i+1),comanda:null})),
    historico: []
  };
  const examples = [
    {m:2,p:"pix",i:{batata:2,suco:2},h:0},
    {m:7,p:"credito",i:{frango:1,suco:2},h:1},
    {m:4,p:"debito",i:{sanduiche:2,agua:1},h:2},
    {m:1,p:"dinheiro",i:{batata:1,frango:1},h:3},
    {m:3,p:"pix",i:{sanduiche:1,suco:1},h:3}
  ];
  initial.historico = examples.flatMap(({m,p,i,h})=>[0,24].map((shift)=>{
    const criado = new Date(Date.now()-(h+shift)*3600000-12*60000).toISOString();
    const fechamento = new Date(Date.now()-(h+shift)*3600000).toISOString();
    const itens = orderItems(menuDemo,i);
    return {id:uuid(),mesa:m,abertura:criado,fechamento,pagamento:p,total:sum([{itens}]),
      pedidos:[{id:uuid(),origem:"Exemplo",criado,status:"pronto",pronto:fechamento,itens}]};
  }));
  const criado=currentTs();
  initial.mesas[2].comanda={id:uuid(),abertura:criado,conta:null,pedidos:[{id:uuid(),origem:"Exemplo",criado,status:"novo",itens:orderItems(menuDemo,{frango:1})}]};
  initial.mesas[2].chamado=criado;
  initial.mesas[5].comanda={id:uuid(),abertura:criado,conta:{metodo:"pix",valor:null,horario:criado},pedidos:[{id:uuid(),origem:"Exemplo",criado,status:"pronto",pronto:criado,itens:orderItems(menuDemo,{suco:1,sanduiche:1})}]};
  return initial;
}
function demoBook() {
  const stored=JSON.parse(localStorage.getItem(dbKey)||"null");
  if(stored?.lojas)return stored;
  const book={lojas:{piloto:{slug:"piloto",nome:"Restaurante piloto",mensalidade:9900,vencimento:10,
    pagamentos:{},acessos:[],dados:stored?.mesas?stored:demoSeed()}}};
  localStorage.setItem(dbKey,JSON.stringify(book));
  return book;
}
function operatorDemo(book,acao,dados) {
  if(acao==="lojas")return {role:"operador",nome:"Administrador de teste",lojas:Object.values(book.lojas).map(
    ({dados:catalogo,pagamentos,...item})=>({...item,pagamento:pagamentos[dados.mes]??null}))};
  const slug=dados.slug, existing=book.lojas[slug];
  if(acao==="salvar-loja"){
    if(dados.editar!==Boolean(existing))throw new Error(existing?"Esse identificador já existe.":"Loja não encontrada.");
    book.lojas[slug]={...existing,slug,nome:dados.nome,mensalidade:dados.mensalidade,vencimento:dados.vencimento,
      dados:existing?.dados??{menu:[],mesas:[],historico:[]},pagamentos:existing?.pagamentos??{},acessos:existing?.acessos??[]};
  } else if(acao==="autorizar-acesso" && existing){
    if(Object.values(book.lojas).some(l=>l.acessos.some(a=>a.email===dados.email)))throw new Error("Este e-mail já tem acesso cadastrado.");
    existing.acessos.push({email:dados.email,nome:dados.nome,papel:dados.papel});
  } else if(acao==="registrar-mensalidade" && existing){
    existing.pagamentos[dados.mes]??={pago_em:currentTs(),valor:existing.mensalidade};
  } else if(acao==="reabrir-mensalidade" && existing){
    delete existing.pagamentos[dados.mes];
  } else throw new Error("Loja ou ação não encontrada.");
  localStorage.setItem(dbKey,JSON.stringify(book));
  return {ok:true};
}
const photoLimit=4;
const productPhotos=item=>Array.isArray(item?.fotos)?item.fotos:item?.foto?[item.foto]:[];
function productPhoto(photo) {
  if (typeof photo !== "string") return "";
  if (/^fotos\/[a-z0-9-]+\.webp$/.test(photo)) return "./"+photo;
  if (live && /^storage:[a-z0-9-]{3,40}\/[a-f0-9-]{36}\.jpg$/.test(photo)) {
    return config.url.replace(/\/$/,"")+"/storage/v1/object/public/mesa8-cardapio/"+photo.slice(8);
  }
  if (!live && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)) return photo;
  return "";
}
function imageJpeg(file) {
  if (file.size > 12*1024*1024) throw new Error("Escolha uma foto com até 12 MB.");
  const local=URL.createObjectURL(file);
  return new Promise((resolve,reject)=>{
    const image=new Image();
    image.onload=()=>{
      const maxSide=768;
      const ratio=Math.min(1,maxSide/Math.max(image.naturalWidth,image.naturalHeight));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
      const ctx=canvas.getContext("2d",{alpha:false});
      ctx.fillStyle="#fff";
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      canvas.toBlob(blob=>blob ? resolve(blob) : reject(new Error("Não foi possível preparar a foto.")),"image/jpeg",.74);
    };
    image.onerror=()=>reject(new Error("Não foi possível abrir a foto. Experimente JPG, PNG ou WebP."));
    image.src=local;
  }).finally(()=>URL.revokeObjectURL(local));
}
async function uploadProductPhoto(file) {
  const blob=await imageJpeg(file);
  if (!live) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(new Error("Não foi possível salvar a foto."));
      reader.readAsDataURL(blob);
    });
  }
  const result = await request("/api/foto", {body:blob, type:"image/jpeg"});
  return result.foto;
}
function saveDemoProduct(db, data, book) {
  const product=db.menu.find(item=>item.id===data.id && !item.excluido);
  if (data.id && !product) throw new Error("Produto não encontrado.");
  const next={id:product?.id??uuid(),nome:data.nome,desc:data.desc,grupo:data.grupo,preco:data.preco,
    custo:data.custo,ativo:data.ativo,fotos:data.fotos};
  if (product) Object.assign(product,next);
  else db.menu.push(next);
  try {localStorage.setItem(dbKey,JSON.stringify(book));}
  catch (error) {
    if (error.name==="QuotaExceededError") throw new Error("O armazenamento desta prévia está cheio.");
    throw error;
  }
  return {ok:true};
}
function cleanTable(table,guest) {
  if (!guest) return table;
  const {numero,versao,comanda,chamado=null}=table;
  return {numero,versao,chamado,comanda:comanda && {...comanda,pedidos:comanda.pedidos.map(order=>({...order,origem:undefined,itens:order.itens.map(({custo,...item})=>item)}))}};
}
function demoRpc(params) {
  const book=demoBook(), action=params.acao, data=params.dados ?? {};
  const session=readSession();
  if(session?.role==="operador" && !params.qr)return operatorDemo(book,action,data);
  const store=book.lojas[params.loja??shop];
  if(!store)throw new Error("Loja não encontrada.");
  const db=store.dados;
  const guest=Boolean(params.qr);
  const role=guest ? "cliente" : session?.role;
  if (!role) throw new Error("Entre com uma conta da equipe.");
  const table=guest ? db.mesas.find(m=>m.token===params.qr && m.ativa!==false) : db.mesas.find(m=>m.numero===params.mesa);
  if (action==="estado") {
    if (guest && !table) throw new Error("Este QR Code não corresponde a uma mesa do piloto.");
    const menu=db.menu.filter(item=>!item.excluido && (role==="gerente" || item.ativo!==false))
      .map(item=>{
        const {custo,...visible}=item;
        const fallback=menuDemo.find(seed=>seed.id===item.id)?.fotos??[];
        const fotos="fotos" in item || "foto" in item ? productPhotos(item) : fallback;
        return {ativo:true,...(role==="gerente"?item:visible),fotos};
      });
    return {role,nome:session?.nome,loja:store.slug,loja_nome:store.nome,menu,
      mesas:guest?[cleanTable(table,true)]:db.mesas.filter(m=>role==="gerente" || m.ativa!==false),
      historico:role==="gerente"?db.historico:[]};
  }
  if (["salvar-mesa","alternar-mesa"].includes(action)) {
    if(role!=="gerente")throw new Error("Ação exclusiva do gerente.");
    if(action==="salvar-mesa"){
      if(table)throw new Error("Essa mesa já está cadastrada.");
      db.mesas.push({numero:params.mesa,versao:1,token:uuid(),comanda:null,ativa:true});
      db.mesas.sort((a,b)=>a.numero-b.numero);
    } else {
      if(!table || table.comanda || table.versao!==params.versao)throw new Error("A mesa mudou ou ainda tem comanda aberta.");
      table.ativa=table.ativa===false;
      table.versao++;
    }
    localStorage.setItem(dbKey,JSON.stringify(book));
    return {ok:true};
  }
  if (["salvar-produto","excluir-produto"].includes(action)) {
    if (role!=="gerente") throw new Error("Somente o gerente pode editar o cardápio.");
    if (action==="salvar-produto") return saveDemoProduct(db,data,book);
    const item=db.menu.find(product=>product.id===data.id && !product.excluido);
    if (!item) throw new Error("Produto não encontrado.");
    item.excluido=true;
    item.ativo=false;
    localStorage.setItem(dbKey,JSON.stringify(book));
    return {ok:true};
  }
  if (!table || table.ativa===false) throw new Error("Mesa indisponível.");
  const now=currentTs();
  if (guest && action==="pedido") throw new Error('Os pedidos são feitos pelo garçom. Toque em "Chamar garçom".');
  if (action==="chamar" && guest) {
    table.chamado ??= now;
    localStorage.setItem(dbKey,JSON.stringify(book));
    return {ok:true};
  }
  if (action==="atender" && !guest) {
    table.chamado=null;
    localStorage.setItem(dbKey,JSON.stringify(book));
    return {ok:true};
  }
  const current=table.comanda;
  if (action==="pedido" && [...db.mesas.map(m=>m.comanda),...db.historico].some(c=>c?.pedidos.some(p=>p.id===data.id))) return {ok:true};
  if (table.versao!==params.versao) throw new Error("A comanda mudou. Confira a mesa antes de continuar.");
  if (action==="pedido") {
    const items=orderItems(db.menu.filter(item=>!item.excluido && item.ativo!==false),data.itens || {});
    if (data.precos && items.some(item=>data.precos[item.id]!==item.preco)) {
      throw new Error("O preço do cardápio mudou. Confira o carrinho e envie novamente.");
    }
    if (!items.length || current?.conta) throw new Error("Esta mesa pediu a conta ou o carrinho está vazio.");
    table.comanda ||= {id:uuid(),abertura:now,conta:null,pedidos:[]};
    table.comanda.pedidos.push({id:data.id,origem:guest?"Cliente pelo QR":session.nome,criado:now,status:"novo",itens:items});
  } else if (action==="conta") {
    if (!current) throw new Error("A mesa ainda está sem pedidos.");
    if (!Object.hasOwn(payments,data.metodo)) throw new Error("Escolha uma forma de pagamento.");
    if (data.metodo==="dinheiro" && (!Number.isInteger(data.valor) || data.valor<sum(current.pedidos))) throw new Error("Informe um valor em dinheiro suficiente para a conta.");
    current.conta ??={metodo:data.metodo,valor:data.metodo==="dinheiro"?data.valor:null,horario:now};
  } else if (["confirmar","pronto"].includes(action) && !guest) {
    const order=current?.pedidos.find(p=>p.id===data.id);
    if (!order) throw new Error("Pedido fora da comanda atual.");
    if (action==="confirmar" && order.status==="novo") {
      if (!Number.isInteger(data.minutos) || data.minutos<1 || data.minutos>180) throw new Error("Informe entre 1 e 180 minutos.");
      Object.assign(order,{status:"preparo",minutos:data.minutos,confirmado:now});
    }
    if (action==="pronto" && order.status==="preparo") Object.assign(order,{status:"pronto",pronto:now});
    else if (action==="pronto" && order.status==="novo") throw new Error("Confirme o pedido antes de marcá-lo como pronto.");
  } else if (action==="fechar" && role==="gerente") {
    if (!current?.conta || current.pedidos.some(p=>p.status!=="pronto") || !Object.hasOwn(payments,data.metodo)) throw new Error("Solicite a conta, confira a forma de pagamento e finalize os pedidos antes de encerrar.");
    db.historico.unshift({...current,mesa:table.numero,total:sum(current.pedidos),fechamento:now,pagamento:data.metodo});
    table.comanda=null;
    table.chamado=null;
    table.versao++;
  } else throw new Error("Seu perfil não tem permissão para essa ação.");
  localStorage.setItem(dbKey,JSON.stringify(book));
  return {ok:true};
}
async function request(path, {body, type = "application/json"} = {}) {
  const send = async () => {
    const response = await fetch(path, {
      method:"POST", headers:{"Content-Type":type}, credentials:"same-origin", cache:"no-store",
      body:type === "application/json" ? JSON.stringify(body) : body
    });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(value.message || "Falha ao acessar o serviço.");
      error.status = response.status;
      error.code = value.code;
      throw error;
    }
    return value;
  };
  return (body?.role || path === "/api/foto") && navigator.locks
    ? navigator.locks.request("comandass-sessao-" + roleRoute, send)
    : send();
}
async function rpc(action, {mesa=null,qr=null,versao=null,dados={}}={}) {
  const params={acao:action,mesa,qr,versao,dados,loja:live?(requestedShop||readSession()?.loja||null):shop};
  if (!live) {
    const run=()=>demoRpc(params);
    return action!=="estado" && navigator.locks ? navigator.locks.request(dbKey,run) : run();
  }
  return request("/api/rpc",{body:{...params,role:qr?null:roleRoute}});
}
async function restoreSession() {
  if (live) liveProfile = await request("/api/sessao", {body:{role:roleRoute,loja:requestedShop}});
  return readSession();
}
async function signIn(role,email,password) {
  if (!live) {
    const names={gerente:"Gerente de teste",funcionario:"Garçom de teste",operador:"Administrador de teste"};
    sessionStorage.setItem(loginKey,JSON.stringify({role,nome:names[role],loja:shop}));
    return null;
  }
  liveProfile = await request("/api/login", {body:{role,email,password,loja:requestedShop}});
  return liveProfile.loja && liveProfile.loja !== shop ? liveProfile.loja : null;
}
async function signUp(email,password) {
  await request("/api/cadastro", {body:{email,password}});
}
async function signOut() {
  try {
    if (live) await request("/api/sair", {body:{role:roleRoute}});
  } finally {
    clearSession();
  }
}
