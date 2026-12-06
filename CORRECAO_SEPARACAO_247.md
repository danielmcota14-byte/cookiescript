# Separação do automático 24/7 do manual — OctoCookie Bot 24/7 (ETH)

O automático 24/7 agora é independente do trader manual: par próprio
(ETH/USDT), carteira própria (a criada no OctoCookie/Cryptex) e estratégia
própria travada ("Como foi testado"). O manual não foi alterado.

## 1. Par — só ETH/USDT, nunca o do manual

- `public/octocookie-app/modo247.js`
  - `FIELD_IDS` não inclui mais `tradePairSelect`: o par do manual não é
    lido nem enviado.
  - `api.headless()`: apaga `tradePairSelect` dos campos recebidos, força
    `CONFIG.pair = 'ETH_USDT'` e aplica a estratégia travada antes de ligar.
  - `collectConfig()`: envia só os campos do automático + a estratégia
    travada (não lê `octo_hg_v3`).
- `bot-server/server.js` — `POST /247/arm`: sobrescreve
  `fields.tradePairSelect = 'ETH_USDT'` e ignora o `hg` do cliente.
- `bot-server/runner.js`: sem mudança de comportamento; a página headless
  recebe a estratégia travada e a grava também em `octo_247_estrategia`.

## 2. Carteira e seed — só a do OctoCookie (Cryptex)

- O campo de colar seed/chave privada (`o247Secret` editável) e o campo de
  índice da conta (`o247Idx`) foram REMOVIDOS do card 24/7.
- No lugar:
  - campo **somente leitura, mascarado** (`••••••••••••`) com a seed da
    carteira Cryptex, só para conferir que é a carteira certa;
  - linha com o endereço da carteira (`0x...`);
  - campo de **senha da carteira Cryptex**, digitada uma vez no navegador.
- Fluxo ao clicar em ATIVAR 24/7:
  1. Sem carteira Cryptex (IndexedDB `cryptoWalletDB`, store `wallets`,
     id `primary`), o botão ATIVAR fica bloqueado e aparece
     "Crie a carteira no Cryptex primeiro." — sem fallback para colar
     seed, sem MetaMask, sem criar carteira sozinho.
  2. A senha destrava a seed **no navegador** (mesma criptografia do
     Cryptex: PBKDF2 + AES, via CryptoJS — adicionado ao `<head>` do
     `octocookie.html`, mesma versão do `cryptex.html`).
  3. A seed é usada só em memória para derivar a chave (`deriveKey`, conta
     0) e é apagada logo depois. Só a chave derivada viaja, cifrada por
     Diffie-Hellman + AES-256-GCM, como antes. A seed nunca aparece em
     texto claro, nunca vai para log, nunca é salva nem enviada.
  4. O endereço derivado tem de conferir com o endereço guardado no
     Cryptex, senão o pareamento é abortado.
- O automático usa SÓ o saldo dessa carteira (USDT para comprar, ETH para
  o gas; reserva de gas de 0,01 ETH mantida pelo motor).

## 3. Estratégia única do automático — travada em "Como foi testado"

Constante `ESTRATEGIA_247` (em `modo247.js` e em `bot-server/server.js`):

| Campo | Valor |
|---|---|
| trader | holograma (Só Holograma) |
| modo | tendencia |
| barra | 100 |
| filtro / filtroN | off / 3 |
| stopVivo | true |
| auto | false |

Isso dá, por `paramsBarra(100)`: exposição 100%, stop móvel 8%, limiar
3,5%, janela 30 velas de 8h. Horas de operação 0–24 (já forçadas).

- Guardada em chave própria `octo_247_estrategia` (localStorage), separada
  do perfil manual (`octo_hg_v3`), que o automático nunca lê nem envia.
- Aplicada em 3 lugares (defesa em profundidade): o navegador envia a
  travada, o servidor ignora o `hg` do cliente e usa a travada, e o
  `headless()` aplica a travada no motor antes de ligar (`aplicarBarra(100)`).
- O perfil manual continua como está — inclusive se estiver em 35%.

## 4. O que NÃO mudou

Manual, simulador, analisador, OctoToken, SERVER_MASTER_KEY, par
ETH_USDT (WETH/USDT) e lógica de swap.

## 5. Testes

- `node --check` nos JS alterados: OK.
- `bot-server/test/page.test.mjs`: novos testes de separação —
  (a) headless com `tradePairSelect='AAPL_USDC'` continua `ETH_USDT`;
  (b) com perfil manual em 35% o motor do automático fica em barra 100,
  filtro off, stop 8%, limiar 3,5%, janela 30;
  (c) sem carteira Cryptex o ATIVAR fica bloqueado e a mensagem é
  "Crie a carteira no Cryptex primeiro."
- `bot-server/test/server.test.mjs`: o `/247/arm` agora sobrescreve o par
  para `ETH_USDT` e ignora o `hg` do cliente (teste atualizado).
- Teste em `/tmp`: `descriptografarSeed` abre uma seed cifrada no formato
  do Cryptex (senha certa) e recusa senha errada; `deriveKey` da seed
  destravada gera o endereço da carteira.

## 6. Para colocar no ar (Render)

1. Subir esta versão no serviço `octocookie-bot-24x7` e fazer o redeploy
   (o `Dockerfile` já copia `bot-server` + `public/octocookie-app`).
2. Nenhuma variável nova. `SERVER_MASTER_KEY` continua opcional (só para
   "reiniciar sozinho").
3. Antes de ligar o automático: criar a carteira no Cryptex (se ainda não
   existir) e colocar USDT + um pouco de ETH para o gas nela.
4. Testar primeiro em simulação / valor pequeno: é trade real.
