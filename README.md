# COMANDASS

PWA com cardápio por QR, pedidos do salão, painel da cozinha, fechamento da comanda e acompanhamento mensal das lojas.

## Acesso e cadastro

- **Administração**: cadastre o restaurante, a mensalidade e o dia de vencimento. Em **Acessos e links**, autorize um e-mail para a função correta e abra o link do gerente ou do funcionário da loja.
- Cada pessoa escolhe a própria senha em **Criar acesso com e-mail** e entra pela área correspondente. Não há confirmação por e-mail: o acesso fica ligado à primeira conta que entra com o e-mail autorizado (para liberar outra conta, apague o campo `uid` do documento em `autorizacoes`). O mesmo login do gerente pode ser usado no celular e no computador.
- **Gerente e caixa → Mesas → Gerenciar mesas**: cadastre uma mesa. Selecione-a e abra **QR da mesa** para imprimir o QR. É possível desativar uma mesa sem comanda e reativá-la usando o mesmo QR.
- **Gerente, caixa ou funcionário → Ativar som**: toque um som de teste e habilite o aviso para mesas que chamam o garçom ou pedem a conta. Em **Chamados**, a equipe vê as mesas chamando e o que está em cada comanda aberta. Mantenha o painel aberto no computador. Ao reabrir a página, ative o som novamente.
- **Gerente e caixa → Cardápio**: cadastre, edite ou exclua produtos, envie até quatro fotos e controle a disponibilidade. O cardápio da loja é compartilhado entre o cliente, o garçom e o caixa. Pedidos antigos preservam o preço lançado.
- Em **Administração → Lojas**, escolha o mês e confira se a loja está paga, pendente ou atrasada. Registre o pagamento depois de receber e conferir. A função registra o recebimento, sem movimentar dinheiro.

## Prévia e ensaio

O endereço publicado abre para visitantes. As áreas da equipe usam o login da COMANDASS. Para testar com dados fictícios, abra `/?acesso=1&demo=1`. Os dados desse modo ficam no navegador.

1. Abra **Cardápio de teste** (mesa 8) e toque em **Chamar garçom**. O cliente vê o cardápio, mas não faz pedidos.
2. Em outra aba, abra **Funcionário**. Em **Chamados**, a mesa 8 aparece chamando. Toque em **Lançar pedido**, lance um suco e uma batata e marque o chamado como **Atendido**.
3. Em **Cozinha**, confirme os pedidos, informe a previsão e marque-os como prontos.
4. No cardápio, escolha **Pedir a conta**, selecione **Dinheiro** e informe R$ 50. Para a conta de R$ 33, a equipe verá R$ 17 de troco.
5. Em **Gerente e caixa**, confirme o recebimento. A mesa fica livre, e o pagamento entra no histórico.
6. Chame o garçom de novo pelo mesmo QR. O próximo pedido lançado abre uma nova comanda.

O botão **Imprimir resumo** gera uma comanda sem valor fiscal. O caixa emite a nota no emissor do restaurante.

## Vercel e desenvolvimento

A Vercel serve a interface e os arquivos do PWA em `public/`. A pasta `api/` contém as funções que conversam com o Firebase (Authentication e Firestore) na mesma origem e usam cookies `HttpOnly`. As regras do salão ficam em `server/regras.js`; o navegador nunca acessa o banco direto (`firestore.rules` nega tudo).

1. Com Node.js 24, execute `npm test`. Para ver a interface com dados fictícios, execute `python -m http.server 8080 --directory public` e abra `http://localhost:8080/?demo=1`.
2. Publique a pasta do projeto na Vercel. O arquivo `vercel.json` define a pasta pública, a região (São Paulo) e os cabeçalhos. O ID do projeto Firebase e a chave pública da Web estão em `server/project.json`. A chave da conta de serviço fica só na variável `FIREBASE_SERVICE_ACCOUNT` da Vercel (Firebase → Configurações do projeto → Contas de serviço → Gerar nova chave privada). Com os emuladores do Firebase e Java 21, `npm run test:firebase` testa o fluxo completo.
3. O vínculo de cada conta com a loja é definido no servidor, pelo e-mail autorizado. O primeiro administrador é autorizado no console do Firebase, em Firestore: crie a coleção `autorizacoes`, um documento com o e-mail (minúsculo) como ID e os campos `nome` (texto), `papel` = `operador` e `loja` = null. Os demais acessos são criados pelo painel de administração. Não adicione senhas ou chaves ao repositório.
4. As fotos são públicas para uso no cardápio pelo QR e ficam no Firestore (até 500 KB cada), servidas por `/api/foto`. O upload é restrito ao gerente da loja proprietária.
5. A URL da mesa é compartilhável. Para suspender o acesso pelo QR, desative a mesa no painel do gerente quando a comanda estiver encerrada.

## Fotos de demonstração

Imagens ilustrativas sob a [licença do Pexels](https://www.pexels.com/pt-br/license/).

- [Batata crocante](https://www.pexels.com/photo/close-up-of-fries-in-a-bowl-5860680/)
- [Iscas de frango](https://www.pexels.com/photo/close-up-of-crispy-fried-chicken-on-plate-33254639/)
- [Sanduíche](https://www.pexels.com/photo/bread-with-cheese-and-arugula-18999547/)
- [Suco de laranja](https://www.pexels.com/photo/fresh-orange-juice-in-glass-and-jug-33173889/)
- [Água](https://www.pexels.com/photo/glass-of-water-on-a-table-25595771/)

A biblioteca QR Code Generator 2.0.4 está em `public/qr.js` sob licença MIT.
