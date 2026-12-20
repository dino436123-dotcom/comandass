"use strict";

const accessProfiles = {
  gerente: {
    title: "Gerente e caixa",
    description: "Gerencie o cardápio, acompanhe as comandas e feche as contas.",
    heading: "Sua operação à vista."
  },
  funcionario: {
    title: "Funcionário",
    description: "Atenda os chamados, lance pedidos e acompanhe as comandas.",
    heading: "Do salão à cozinha."
  },
  operador: {
    title: "Administração",
    description: "Cadastre lojas, libere acessos e acompanhe as mensalidades.",
    heading: "Suas lojas em um só painel."
  }
};

function entryHeader(href, label, secondary = "") {
  return `<header class="public-header public-width">${brand()}
    <nav aria-label="Menu principal">${secondary}
      <a class="button alt" href="${safe(href)}">${safe(label)}</a>
    </nav></header>`;
}

function whatsappLink() {
  if (!/^[1-9][0-9]{7,14}$/.test(config.whatsapp ?? "")) return "";
  const message = "Olá! Gostaria de conhecer a COMANDASS para meu estabelecimento.";
  return "https://wa.me/" + config.whatsapp + "?text=" + encodeURIComponent(message);
}

function profileLinks(heading = "h3") {
  return Object.entries(accessProfiles).map(([key, profile]) => `<a class="profile-card" href="${url("painel", key)}">
    <span class="flow-icon ${key}-icon" aria-hidden="true"></span><${heading}>${profile.title}</${heading}>
    <p>${profile.description}</p><span class="profile-action">Entrar</span>
  </a>`).join("");
}

function landing() {
  const contact = whatsappLink();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.email ?? "") ? config.email : "";
  const contactButton = contact
    ? `<a class="button whatsapp-button" href="${safe(contact)}">Falar no WhatsApp</a>`
    : "";
  root.innerHTML = `<div class="public-page">${entryHeader(
    "#entrar", "Entrar", '<a class="public-nav-link" href="#como-funciona">Como funciona</a>'
  )}
    <section class="public-hero public-width" aria-labelledby="intro-title">
      <div class="hero-copy">
        <p class="public-kicker">Para bares e restaurantes</p>
        <h1 id="intro-title">Da mesa ao caixa, <em>tudo em ordem.</em></h1>
        <p class="hero-description">Cardápio por QR Code, pedidos na cozinha e comandas digitais para sua equipe atender pelo celular ou computador.</p>
        <div class="primary-links">${contactButton}<a class="button ${contact ? "alt" : ""}" href="#entrar">Acessar minha conta</a></div>
      </div>
      <figure class="hero-visual">
        <img src="./fotos/atendimento.webp" alt="Garçom de avental vermelho lançando um pedido pelo celular" width="1536" height="1024" fetchpriority="high">
      </figure>
    </section>
    <section id="como-funciona" class="public-flow" aria-labelledby="flow-title">
      <div class="public-width">
        <h2 id="flow-title">Como funciona no salão</h2>
        <div class="flow-layout">
          <div class="flow-grid">
            <article><span class="flow-icon qr-icon" aria-hidden="true"></span><div><h3>Atendimento na mesa</h3><p>O cliente escaneia o QR Code, vê o cardápio com fotos e chama o garçom ou pede a conta. O garçom lança os pedidos e acompanha a comanda.</p></div></article>
            <article><span class="flow-icon kitchen-icon" aria-hidden="true"></span><div><h3>Preparo na cozinha</h3><p>A equipe recebe o pedido, informa a previsão e marca quando estiver pronto.</p></div></article>
            <article><span class="flow-icon bill-icon" aria-hidden="true"></span><div><h3>Fechamento no caixa</h3><p>O cliente informa como vai pagar. O caixa confirma o recebimento e libera a mesa.</p></div></article>
          </div>
          <div class="flow-photos">
            <img src="./fotos/cliente-escaneando-qr.webp" width="1536" height="1024" loading="lazy" decoding="async" alt="Cliente com o celular diante do QR Code da mesa">
            <img src="./fotos/mesa-servida.webp" width="1536" height="1024" loading="lazy" decoding="async" alt="Mesa servida com comida brasileira em um bistrô">
          </div>
        </div>
      </div>
    </section>
    <section id="entrar" class="profiles public-width landing-profiles" aria-labelledby="landing-access-title">
      <h2 id="landing-access-title">Entre na sua conta</h2>
      <p>Escolha o painel que você usa no dia a dia.</p>
      <nav class="profile-grid" aria-label="Painéis da COMANDASS">${profileLinks()}</nav>
    </section>
    <footer class="public-footer public-width">${brand()}
      <nav aria-label="Contato e privacidade">
        ${contact ? `<a href="${safe(contact)}">WhatsApp</a>` : ""}
        ${email ? `<a href="mailto:${safe(encodeURIComponent(email).replace("%40","@"))}">${safe(email)}</a>` : ""}
        ${button("Privacidade e cookies","cookies","footer-link")}
      </nav>
    </footer>
  </div>`;
}

function accessSelection() {
  root.innerHTML = `<div class="public-page public-auth">
    ${entryHeader(home() + (route.has("demo") ? "?demo=1" : ""), "Página inicial")}
    <section class="profiles public-width" aria-labelledby="profile-title">
      <h1 id="profile-title">Área de acesso</h1>
      <p>${live ? "Escolha o painel da sua conta." : "Escolha um painel para testar com dados de exemplo."}</p>
      <nav class="profile-grid" aria-label="Painéis da COMANDASS">${profileLinks("h2")}</nav>
      ${live ? "" : `<a class="public-text-link" href="${url("mesa", "demo-mesa-8", "piloto")}">Testar o cardápio como cliente</a>`}
    </section>
  </div>`;
}

function login() {
  const profile = accessProfiles[role];
  document.title = profile.title + " · COMANDASS";
  root.innerHTML = `<div class="public-page public-auth">
    ${entryHeader(url("acesso", "1"), "Trocar área")}
    <div class="login-layout public-width">
      <section class="login-visual" aria-hidden="true"><div><strong>${profile.heading}</strong><p>${profile.description}</p></div></section>
      <section class="login-content" aria-labelledby="login-title">
        <p class="public-kicker">${live ? "Área de acesso" : "Demonstração"}</p>
        <h1 id="login-title">${profile.title}</h1>
        ${requestedShop && live ? `<p class="login-store">Loja <strong>${safe(requestedShop)}</strong></p>` : ""}
        <p class="login-description">${live ? "Entre com o e-mail autorizado para este painel." : "Explore o painel com uma conta de teste."}</p>
        ${live ? `<form class="login-form" data-form="login">
          <p class="auth-feedback" data-auth-feedback role="alert" hidden></p>
          <label class="field">E-mail<input name="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="seu@email.com" required></label>
          <div class="password-field"><label class="field">Senha<input name="senha" type="password" autocomplete="current-password" required></label>
            ${button("Mostrar", "mostrar-senha", "password-toggle", 'aria-label="Mostrar senha"')}</div>
          <button class="button" type="submit">Entrar</button>
        </form><div class="login-first"><span>Primeiro acesso?</span>
          ${button("Criar acesso com e-mail", "criar-acesso", "text-button")}</div>`
        : button("Entrar na demonstração", "demo-login", "login-demo")}
      </section>
    </div>
  </div>`;
}

function openSignup(email) {
  showModal(`<form class="login-form signup-form" data-form="criar-acesso">
    <h2>Criar acesso</h2><p class="muted">Use o e-mail que foi autorizado para esta área.</p>
    <p class="auth-feedback" data-auth-feedback role="alert" hidden></p>
    <label class="field">E-mail<input name="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" value="${safe(email)}" required></label>
    <div class="password-field"><label class="field">Sua senha<input name="senha" type="password" minlength="8" autocomplete="new-password" aria-describedby="password-hint" required></label>
      ${button("Mostrar", "mostrar-senha", "password-toggle", 'aria-label="Mostrar senha"')}</div>
    <p id="password-hint" class="note">Use pelo menos 8 caracteres.</p>
    ${modalFooter("Criar acesso")}
  </form>`);
}

function togglePassword(control) {
  const input = control.closest(".password-field").querySelector("input");
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  control.textContent = show ? "Ocultar" : "Mostrar";
  control.setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
}

function authFeedback(form, message, error = true) {
  const output = form.querySelector("[data-auth-feedback]");
  if (!output) return false;
  output.classList.toggle("success", !error);
  output.setAttribute("role", error ? "alert" : "status");
  output.hidden = !message;
  output.textContent = message;
  return true;
}

function authMessage(error) {
  if (error.code === "email_not_confirmed") {
    return "Confirme seu e-mail pelo link enviado no cadastro. Confira também o spam e depois tente entrar de novo.";
  }
  if (error.code === "invalid_credentials") return "E-mail ou senha incorretos. Confira os dados e tente novamente.";
  if (error.status === 429) return "Muitas tentativas. Aguarde um pouco e tente novamente.";
  if (error instanceof TypeError) return "Não foi possível conectar. Confira a internet e tente novamente.";
  return error.message;
}
