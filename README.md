# COMANDASS

PWA com cardápio por QR, pedidos do salão, painel da cozinha, fechamento da comanda e acompanhamento mensal das lojas.

## Acesso e cadastro

- **Administração**: cadastre o restaurante, a mensalidade e o dia de vencimento. Em **Acessos e links**, autorize um e-mail para a função correta e abra o link do gerente ou do funcionário da loja.
- Cada pessoa escolhe a própria senha em **Criar acesso com e-mail**, confirma o endereço e volta à entrada correspondente. O mesmo login do gerente pode ser usado no celular e no computador.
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

A Vercel serve a interface e os arquivos do PWA em `public/`. A pasta `api/` contém as funções que conversam com o Supabase na mesma origem e usam cookies `HttpOnly`.

1. Com Node.js 24, execute `npm test`. Para ver a interface com dados fictícios, execute `python -m http.server 8080 --directory public` e abra `http://localhost:8080/?demo=1`.
2. Publique a pasta do projeto na Vercel. O arquivo `vercel.json` define a pasta pública e os cabeçalhos. O endereço e a chave publicável do Supabase atual estão em `server/project.json`. Os arquivos SQL em `supabase/` servem para inicializar **um banco novo**. Para usar o banco atual, publique sem executá-los, exceto as migrações novas de `supabase/migrations/` que ainda não foram aplicadas: rode cada uma uma vez no SQL Editor, antes de publicar a interface que depende dela (por exemplo, `202612200001_chamar_garcom.sql` para o botão **Chamar garçom**). Ao conectar outro banco, mantenha `mesa8_privado` fora dos esquemas expostos e ajuste o endereço do Supabase também em `public/config.js` e na política de conteúdo de `vercel.json`.
3. Os vínculos do Supabase Auth com as lojas são definidos no servidor. O primeiro operador pode ser autorizado no SQL Editor com um registro em `mesa8_privado.autorizacoes` e papel `operador`, com `loja` nula. Use o e-mail que a pessoa confirmará no Supabase Auth. Não adicione senhas ou chave administrativa ao repositório.
4. As fotos são públicas para uso no cardápio pelo QR. O upload é restrito ao gerente da loja proprietária. Os registros do salão e as mensalidades ficam no esquema protegido.
5. A URL da mesa é compartilhável. Para suspender o acesso pelo QR, desative a mesa no painel do gerente quando a comanda estiver encerrada.

## Fotos de demonstração

Imagens ilustrativas sob a [licença do Pexels](https://www.pexels.com/pt-br/license/).

- [Batata crocante](https://www.pexels.com/photo/close-up-of-fries-in-a-bowl-5860680/)
- [Iscas de frango](https://www.pexels.com/photo/close-up-of-crispy-fried-chicken-on-plate-33254639/)
- [Sanduíche](https://www.pexels.com/photo/bread-with-cheese-and-arugula-18999547/)
- [Suco de laranja](https://www.pexels.com/photo/fresh-orange-juice-in-glass-and-jug-33173889/)
- [Água](https://www.pexels.com/photo/glass-of-water-on-a-table-25595771/)

A biblioteca QR Code Generator 2.0.4 está em `public/qr.js` sob licença MIT.
