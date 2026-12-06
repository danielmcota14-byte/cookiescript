# Correção: "reiniciar sozinho" indisponível (SERVER_MASTER_KEY)

## O que era o erro

Ao marcar **"Reiniciar sozinho"** no card "Bot 24/7 no servidor" e clicar em
ATIVAR 24/7, o site devolvia:

> Erro: Este servidor não tem SERVER_MASTER_KEY: "reiniciar sozinho" indisponível.

Causa: o servidor (`bot-server/server.js`, `POST /247/arm`) só lança esse
erro quando `autoRearm === true` e `process.env.SERVER_MASTER_KEY` está
vazia — ou seja, depois do pareamento da carteira. O site oferecia o
checkbox sem saber se o servidor tinha a chave.

## O que mudou no código

- `bot-server/server.js`
  - Novo `isValidMasterKey()`: a chave tem de ser base64 de 32 bytes.
  - `publicStatus()` (`GET /` e `GET /status`) e `GET /247/status` passam a
    expor `reiniciaSozinhoDisponivel: true/false` (só o booleano — a chave
    nunca sai do servidor).
  - `POST /247/arm` mantém o erro, mas agora explica como resolver
    (configurar a variável no Render ou desmarcar a opção).
  - No boot, o servidor regista um aviso claro no log quando a chave está
    ausente ou inválida. O bot continua a funcionar sem ela; só o
    "reiniciar sozinho" fica indisponível.
- `public/octocookie-app/modo247.js`
  - `atualizar()` desabilita e desmarca o checkbox `#o247Auto` quando
    `reiniciaSozinhoDisponivel === false`, mostra um aviso no card e uma
    linha no status.
  - `ativar()` verifica `/247/status` **antes** do pareamento e falha
    rápido com mensagem clara se a opção marcada está indisponível.
- `bot-server/test/server.test.mjs`
  - Novo teste do campo de status (com chave, sem chave e com chave
    inválida) e da mensagem de erro; sem o opt-in o bot liga normalmente
    mesmo sem chave mestra.

## Passo que só você pode fazer (no Render)

Sem `SERVER_MASTER_KEY` o recurso continua indisponível **por design** —
o código agora só avisa antes e explica. Para ativar:

1. Gere a chave no seu computador (não a partilhe nem a ponha no código):
   `openssl rand -base64 32`
2. No Render, abra o serviço `octocookie-bot-24x7` → **Environment** →
   **Add Environment Variable**: chave `SERVER_MASTER_KEY`, valor gerado
   no passo 1. Salve.
3. Reinicie/redeploy o serviço (o Render reinicia sozinho ao salvar a
   variável). Confirme no log: `SERVER_MASTER_KEY configurada:
   "reiniciar sozinho" disponível.`
4. No site, o checkbox "Reiniciar sozinho" volta a ficar ativo. Marque-o
   e ative o 24/7 de novo.

## Testes

Na pasta `bot-server`: `npm install && npm test`

- `server.test.mjs`: 15/15 ok (inclui o teste novo).
- `runner.test.mjs`: 5/5 ok. `token.test.mjs`: 34/34 ok.
- `page.test.mjs`, `ads.test.cjs` e `adm.test.mjs` já falhavam no zip
  original, antes desta correção (erros pré-existentes, não relacionados:
  `octocookie.html` dá `TypeError` em `render`, `ads` procura um
  `index.html` inexistente e `adm` falha numa asserção) — confirmados
  rodando os mesmos testes no código original.
