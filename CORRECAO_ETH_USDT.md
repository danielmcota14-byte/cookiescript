# Correção: bot 24/7 passa a operar SÓ ETH/USDT (e corrige o crash do par)

Data: 2026-12-06. Decisão do usuário: apagar a Apple e o catálogo xStocks —
só ETH. O par padrão anterior era de ações tokenizadas (AAPLx/USDC) e o bot
travava antes de operar.

## O erro que motivou tudo

Depois de um redeploy no Render, o bot ficava `ARMADO`, preço `null` e:

> `page.evaluate: TypeError: Cannot read properties of undefined (reading 'symbolIn')`
> em `confirmFeeConsentAndStart` (`octocookie.html:1477`), via `modo247.js` activate/headless.

Causa: `TOKEN_PAIRS` começava como `{}` e só era preenchido de forma
assíncrona pelo catálogo xStocks; `CONFIG.pair` padrão era `'AAPL_USDC'`,
mas o catálogo criava as chaves como `'AAPLx_USDC'`. Ou seja,
`TOKEN_PAIRS[CONFIG.pair]` era `undefined` e a linha 1477 quebrava ao ler
`.symbolIn`. O runner também não esperava o catálogo carregar.

## Comparação servidor (bot-server) vs plataforma

O Render usa `./bot-server/Dockerfile`: imagem Playwright v1.49.1, copia
`bot-server` e `public/octocookie-app`, `CMD node bot-server/server.js`.
Por isso a correção vive nesses arquivos — a plataforma (Lovable, `src/`)
não foi tocada.

| Onde | Antes (servidor) | Antes (plataforma/página) | Divergência |
|---|---|---|---|
| `bot-server/server.js:59` | `publicStatus` com `symbol: 'ETHUSDT'` fixo | `CONFIG.pair = 'AAPL_USDC'` | O status dizia ETHUSDT, mas o bot tentava negociar AAPLx. O preço (`runner.snap.price`) vinha da página, do par de ações. |
| `bot-server/runner.js` | `waitForFunction` só esperava `OCTO247.headless`, `ethers` e `state` | `TOKEN_PAIRS` só existia depois do `fetch` do catálogo | O runner chamava `OCTO247.headless` antes de existir qualquer par. |
| `public/octocookie-app/octocookie.html` | — | `TOKEN_PAIRS = {}`, `QUOTE_STABLE = 'USDC'`, `STABLES` só com USDC, `ALLOWED_ASSETS = ['AAPLx','TSLAx','NVDAx','MSFTx','AMZNx']`, `loadXStocksCatalog` buscava `xstocks-tokens.json` | Todo o par dependia de rede + catálogo. O fallback do catálogo usava a chave antiga `AAPL_USDC`, que não batia com as chaves do catálogo (`AAPLx_USDC`). |
| `octocookie.html` `assertActivePair` | — | Exigia quote `USDC` e **bloqueava WETH** como `tokenIn` | WETH era tratado como erro de catálogo, mas é o único jeito de negociar ETH como ERC-20. |
| `octocookie.html` `fetchPriceFromBinance` | — | `underlyingTicker(pair) + 'USDT'` | Para ETH já devolvia `ETHUSDT` (certo); para as ações devolvia `AAPLUSDT` etc. |
| `octocookie.html` `executeSwap` | — | `BUY = USDC → ativo`, `SELL = ativo → USDC`, sem `multicall`/`unwrapWETH9` no ABI do router | O caminho USDC→ETH com unwrap, que o `page.test.mjs` já esperava, não existia no código. |
| `octocookie.html` `rebalReal` (motor Holograma) | — | Chamava `executeSwap('SELL')` para **comprar** ETH e `'BUY'` para **vender** ETH | Direções invertidas em relação ao `executeSwap` documentado. Com o par de ações isso nunca aparecia, porque `modoReal()` só era verdadeiro com `symbolIn === 'ETH'`. |
| `public/octocookie-app/modo247.js` `headless` | Recebia `fields.tradePairSelect` do usuário e copiava para `CONFIG.pair` | Idem | Um valor antigo guardado (`AAPL_USDC`) voltava a quebrar o bot no servidor. |
| `bot/worker.mjs` | Worker legado separado (`BOT_SYMBOL`, padrão `BTCUSDT`) | — | **Não é usado pelo Dockerfile** (`CMD` é o `bot-server/server.js`). Não foi alterado. |

## O que mudou

### Par único e fixo: ETH/USDT
- `public/octocookie-app/octocookie.html`
  - `TOKEN_PAIRS = { ETH_USDT }` definido de forma **síncrona**, sem fetch:
    `tokenIn` WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`,
    `symbolIn 'ETH'`, `cgIn 'ethereum'`, `decimalsIn 18`;
    `tokenOut` USDT `0xdAC17F958D2ee523a2206206994597C13D831ec7`,
    `symbolOut 'USDT'`, `cgOut 'tether'`, `decimalsOut 6`.
  - `CONFIG.pair = 'ETH_USDT'` fixo. O select mostra só `ETH → USDT`.
  - **Removidos**: `XSTOCKS_CATALOG`, `ALLOWED_ASSETS`, `STABLES`,
    `buildTokenPairs`, `loadXStocksCatalog` e o boot do catálogo. A página
    não busca mais `xstocks-tokens.json`. O arquivo
    `public/octocookie-app/xstocks-tokens.json` foi **mantido** no zip só
    porque a página separada `cryptex.html` (explorador de ações, fora do
    bot) ainda o lê — o bot não depende mais dele.
  - `changePair()` fixa o par em `ETH_USDT` e ignora valores antigos.
  - `par()` volta para `ETH_USDT` se `CONFIG.pair` estiver inválido.
  - `confirmFeeConsentAndStart()` agora resolve o par com guarda e lança
    `Par não encontrado: ...` em vez de quebrar em `.symbolIn`.
- `bot-server/runner.js`
  - `waitForFunction` agora também espera `TOKEN_PAIRS['ETH_USDT']`
    existir antes de chamar `OCTO247.headless`.
- `public/octocookie-app/modo247.js`
  - `headless()` força `CONFIG.pair = 'ETH_USDT'` (e o select) em vez de
    copiar um `tradePairSelect` antigo ou vazio.
  - Também traz a correção `SERVER_MASTER_KEY` (ver abaixo).

### Swap ETH (WETH + USDT)
- `assertActivePair()` agora só aceita `ETH_USDT`, exige quote `USDT` e
  WETH como `tokenIn` (WETH intencional, não erro de catálogo).
- `executeSwap()`:
  - `BUY` (USDT → ETH): `exactInputSingle` USDT → WETH via `multicall`
    com `unwrapWETH9` — o ETH chega como **ETH nativo** na carteira.
    O ABI do router ganhou `multicall` e `unwrapWETH9`.
  - `SELL` (ETH → USDT): embrulha (`deposit`) o ETH nativo em WETH só
    o necessário, se o saldo de WETH não bastar, e faz WETH → USDT.
    Aceita `opts.amountEth` (quantidade em ETH) além de `amountToken`.
  - Logs e mensagens que diziam USDC passam a dizer USDT; o log da TX usa
    `pair.symbolOut` em vez de `/USDC` fixo.
- `rebalReal()` (motor Holograma, o modo padrão): as chamadas estavam
  invertidas e foram corrigidas — comprar ETH chama `executeSwap('BUY')`,
  vender ETH chama `executeSwap('SELL')`.
- Preço: sem mudança de lógica — `binanceSymbolForPair` já devolvia
  `ETHUSDT` para ETH, e o preço on-chain (Quoter Uniswap V3) usa
  `pair.tokenIn/tokenOut/decimals`, agora WETH/USDT.
- `lerReal()`: sem mudança de lógica — lê ETH nativo + saldo da quote
  (agora USDT). O campo continua se chamando `usdc` por compatibilidade
  interna; o valor é o saldo em USDT.

### SERVER_MASTER_KEY (portado, não perdido)
- `bot-server/server.js`, `public/octocookie-app/modo247.js`,
  `bot-server/test/server.test.mjs` e `CORRECAO_SERVER_MASTER_KEY.md`
  foram portados da correção anterior: `isValidMasterKey()` (base64 de
  32 bytes), status expõe `reiniciaSozinhoDisponivel` (só o booleano),
  mensagem de erro do `/247/arm` explica o passo no Render, e o
  `modo247.js` desabilita o checkbox quando indisponível. O `symbol`
  do status continua `'ETHUSDT'` — agora verdadeiro.
- Nenhum segredo novo: continua valendo configurar `SERVER_MASTER_KEY`
  no Render com `openssl rand -base64 32` se quiser "reiniciar sozinho".

## O que NÃO mudou
- Valores de stake, limites diários, stops, segurança e taxa de serviço
  (2% do lucro): intactos. Trade real **não** foi ativado por padrão —
  o bot só opera quando você ativa o 24/7 (ou INICIAR na página).
- O OctoToken (`bot-server/token/`, Sepolia) não foi tocado: não é o par
  de troca do bot.
- `cryptex.html`, `dashboard_analisador.html`, `src/` (plataforma) e
  `bot/worker.mjs`: não alterados.

## Avisos — leia antes de ligar com dinheiro real
1. **Teste primeiro em simulação / valor pequeno.** É código de trade
   real: um swap errado gasta saldo de verdade.
2. O par negocia **WETH** (ETH embrulhado). O `BUY` entrega ETH nativo;
   o `SELL` embrulha de volta o necessário. A carteira dedicada precisa
   de ETH para o gás, além do USDT para comprar.
3. O preço de referência é `ETHUSDT` na Binance; o swap é
   **ETH/USDT** (USDT, não USDC). Não confunda os dois estáveis.
4. O motor Holograma (`rebalReal`) agora usa as direções corretas do
   `executeSwap`; o trader original (RSI/SMA/MACD) usa as mesmas
   direções (`BUY` = comprar ETH, `SELL` = vender ETH).

## Testes (rodados em 2026-12-06, Node v24.22.1, numa cópia em /tmp)
- `node --check` OK em `server.js`, `runner.js`, `modo247.js`,
  `page.test.mjs` e nos 4 blocos `<script>` de `octocookie.html`.
- `page.test.mjs`: **7/7 ok** (no original: 0 — travava no próprio erro
  `symbolIn` desta correção). Atualizado para `ETH_USDT`: o teste de
  swap agora chama `executeSwap('BUY')` com 3000 USDT e espera
  `multicall` com `tokenIn USDT → tokenOut WETH`, `recipient` zero e
  unwrap para a carteira.
- `runner.test.mjs`: **5/5 ok**. `token.test.mjs`: **34/34 ok**.
- `server.test.mjs`: **15/15 em 3 de 5 execuções**. Nas outras 2, cai
  só no caso `adulterado` do teste de login Firebase: o teste adultera
  o **último** caractere da assinatura, o que às vezes só muda bits de
  padding — o token continua válido e volta 200 em vez de 401. É um
  artefato do teste, pré-existente (o mesmo código existe no original),
  **não** uma falha de segurança. Não foi corrigido aqui.
- `ads.test.cjs` e `adm.test.mjs`: **não** corrigidos aqui — falham
  igual no original e nesta versão (ads: asserção sobre
  `src/components/ad-bar.tsx`; adm: 8/9, a última é a allowlist de
  scripts do `adm.html`).

## Passo do usuário no Render
1. Suba esta versão (o Dockerfile já copia `bot-server` e
   `public/octocookie-app`): redeploy do serviço `octocookie-bot-24x7`
   no Render. Nenhuma variável de ambiente nova.
2. Se quiser "reiniciar sozinho", configure `SERVER_MASTER_KEY` como
   antes (ver `CORRECAO_SERVER_MASTER_KEY.md`).
3. No site, o par agora aparece só como ETH/USDT. Ative o 24/7 com a
   carteira dedicada e confirme no log/status que o preço aparece e
   `running` fica `true`.
