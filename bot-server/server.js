/**
 * OctoCookie Bot 24/7 — servidor (Render/VPS).
 * Abre o octocookie.html num Chromium sem tela e o deixa operando on-chain sozinho, com a carteira dedicada do usuário.
 *
 *   POST /247/hello   → chave pública ECDH de uso único (Diffie-Hellman)
 *   POST /247/pair    → recebe a chave da carteira cifrada, cria o cofre e DEVOLVE a chave AES-256 (K) ao usuário
 *   POST /247/arm     → recebe K (cifrada), abre o cofre só na memória e liga o bot
 *   POST /247/disarm  → para o bot e apaga a chave da memória
 *   POST /247/wipe    → disarm + apaga o cofre
 *   GET  /247/status  → estado completo (com token)
 * Todas as rotas /247 exigem  Authorization: Bearer <OWNER_TOKEN>.
 */
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ethers } from 'ethers';
import { newHello, openRequest, normalizePk, Vault } from './vault.js';
import { Runner } from './runner.js';
import { createFirebaseVerifier, isAdmin, parseList, AuthError } from './firebase-auth.js';
import { loadTokenConfig } from './token/config.js';
import { ChainService } from './token/chain.js';
import { TokenStore } from './token/store.js';
import { createTokenRouters } from './token/router.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIELD_IDS = new Set(['networkSelect', 'tradePairSelect', 'stakePct', 'slPct', 'tpPct', 'maxTradesInput', 'securityLevel', 'riskLevel', 'usarLimDia']);

// Estratégia ÚNICA do automático 24/7, travada: perfil "Como foi testado"
// (perfis.js id "testado") — Só Holograma, tendência, barra 100, filtro
// off, stop móvel. paramsBarra(100): exposição 100%, stop 8%, limiar
// 3.5%, janela 30 velas de 8h. O servidor IGNORA qualquer perfil (hg)
// enviado pelo cliente e qualquer par que não seja ETH_USDT: o automático
// nunca herda o par nem o perfil do manual.
export const ESTRATEGIA_247 = Object.freeze({ trader: 'holograma', modo: 'tendencia', barra: 100, filtro: 'off', filtroN: 3, stopVivo: true, auto: false });
function estrategia247() { return { ...ESTRATEGIA_247 }; }

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const sameToken = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

// SERVER_MASTER_KEY tem de ser base64 de 32 bytes (ex.: `openssl rand -base64 32`).
// Uma chave ausente, vazia ou com outro tamanho deixa "reiniciar sozinho"
// indisponível — o servidor nunca inventa uma chave sozinho, para não
// escrever no disco uma K que depois não conseguiria decifrar noutro boot.
export function isValidMasterKey(v) {
  if (typeof v !== 'string' || !v.trim()) return false;
  try { return Buffer.from(v.trim(), 'base64').length === 32; } catch { return false; }
}

function cleanFields(f) {
  const out = {};
  for (const [k, v] of Object.entries(f && typeof f === 'object' ? f : {})) {
    if (!FIELD_IDS.has(k)) continue;
    if (typeof v === 'boolean' || typeof v === 'number') out[k] = v; else if (typeof v === 'string' && v.length <= 40) out[k] = v;
  }
  return out;
}
export const DEFAULT_ADMIN_EMAIL = 'danimcota@gmail.com'; // login único do painel /adm (troque com ADMIN_EMAILS no servidor)
export const FEE_MSG_HEAD = 'OctoCookie — destino da taxa de serviço (2%)';
const ADSTERRA_BASE = 'https://api3.adsterratools.com/publisher';

export function createApp({ vault, runner, ownerToken, masterKey, adminToken = '', adminUids = [], adminEmails = [], verifyIdToken = null, adsterraToken = '', fetchFn = fetch, origins = '*', logs = [], now = () => Date.now(), token = null }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: origins === '*' ? true : origins.split(',').map((s) => s.trim()), allowedHeaders: ['Content-Type', 'Authorization'] }));
  app.use(express.json({ limit: '64kb' }));

  // Só uma chave mestra válida habilita "reiniciar sozinho". O valor em si
  // nunca sai do servidor: o status expõe apenas este booleano, para o
  // site poder desativar o checkbox antes de o usuário tentar ligar o bot.
  const masterKeyValid = isValidMasterKey(masterKey);
  const effectiveMasterKey = masterKeyValid ? String(masterKey).trim() : '';

  const publicStatus = () => ({ ok: true, status: 'ok', running: runner.armed() && !!runner.snap?.running, armed: runner.armed(), symbol: 'ETHUSDT', price: runner.snap?.price || null, lastError: runner.lastError || null, reiniciaSozinhoDisponivel: masterKeyValid });
  app.get('/', (_q, r) => r.json(publicStatus()));
  app.get('/health', (_q, r) => r.json({ ok: true }));
  app.get('/status', (_q, r) => r.json(publicStatus()));

  // Destino da taxa de serviço: leitura pública (o site consulta ao abrir). Quem ESCREVE é só o admin (/adm).
  app.get('/fee-recipient', (_q, r) => { const f = vault.feeRecipient(); r.set('Cache-Control', 'no-store'); r.json({ recipient: f?.recipient || null, updatedAt: f?.updatedAt || null }); });

  // ---- Token OctoCookie (pagamentos premium, recompensas): /token/* (usuário) e /adm/token/* (admin) ----
  const tokenRouters = token ? createTokenRouters({ ...token, verifyIdToken, now }) : null;
  if (tokenRouters) app.use('/token', tokenRouters.pub);

  // ---- /adm: login do Firebase (ID token) de um admin da lista ADMIN_UIDS/ADMIN_EMAILS; ADMIN_TOKEN é opcional (diferente do OWNER_TOKEN, que o site publica) ----
  const admHits = new Map(), temToken = adminToken && adminToken.length >= 24, temFirebase = !!verifyIdToken && (adminUids.length + adminEmails.length) > 0;
  app.use('/adm', async (req, res, next) => {
    if (!temToken && !temFirebase) return res.status(503).json({ erro: 'Painel adm desativado: defina FIREBASE_PROJECT_ID + ADMIN_UIDS (ou ADMIN_EMAILS) no servidor.' });
    const ip = req.ip, t = now(), arr = (admHits.get(ip) || []).filter((x) => t - x < 60_000); arr.push(t); admHits.set(ip, arr);
    if (arr.length > 40) return res.status(429).json({ erro: 'Muitas requisições. Aguarde um minuto.' });
    const h = req.headers.authorization || '', tok = h.startsWith('Bearer ') ? h.slice(7) : '';
    res.set('Cache-Control', 'no-store');
    if (tok.split('.').length === 3) { // ID token do Firebase
      if (!temFirebase) return res.status(401).json({ erro: 'Login do Firebase não está habilitado neste servidor.' });
      try {
        const u = await verifyIdToken(tok);
        if (!isAdmin(u, { uids: adminUids, emails: adminEmails })) {
          if (u.email && adminEmails.includes(u.email) && !u.emailVerified) return res.status(403).json({ erro: 'Seu e-mail ainda não foi verificado no Firebase. Entre com o Google ou verifique o e-mail da conta.', uid: u.uid, email: u.email });
          return res.status(403).json({ erro: 'Esta conta não é administradora.', uid: u.uid, email: u.email });
        }
        req.admin = { uid: u.uid, email: u.email }; return next();
      } catch (e) { return res.status(e instanceof AuthError ? e.status : 401).json({ erro: e.message || 'Token inválido.' }); }
    }
    if (temToken && tok && sameToken(tok, adminToken)) { req.admin = { uid: 'token', email: null }; return next(); }
    return res.status(401).json({ erro: 'Faça login com a conta de administrador.' });
  });
  const wrapA = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(400).json({ erro: e.message || 'erro' }); } };

  if (tokenRouters) app.use('/adm/token', tokenRouters.adm); // depois do middleware /adm: só admin entra
  app.get('/adm/ping', (req, r) => r.json({ ok: true, admin: req.admin, adsterra: !!adsterraToken, destinoTaxa: vault.feeRecipient()?.recipient || null }));

  // Define a carteira que recebe os 2%. Exige assinatura DA PRÓPRIA carteira (prova que você controla o endereço, evita erro de digitação).
  app.post('/adm/fee-recipient', wrapA(async (req, res) => {
    const { recipient, message, signature } = req.body || {};
    if (!ethers.isAddress(recipient)) throw new Error('Endereço inválido.');
    const addr = ethers.getAddress(recipient);
    const m = String(message || '').split('\n');
    if (m[0] !== FEE_MSG_HEAD || m[1] !== 'Carteira: ' + addr || !/^Emitido em: /.test(m[2] || '')) throw new Error('Mensagem assinada fora do formato esperado.');
    const quando = Date.parse(m[2].slice('Emitido em: '.length));
    if (!(Math.abs(now() - quando) <= 10 * 60_000)) throw new Error('Assinatura expirada (10 min). Assine de novo.');
    let quem; try { quem = ethers.verifyMessage(message, signature); } catch { throw new Error('Assinatura inválida.'); }
    if (quem !== addr) throw new Error('A assinatura não é desta carteira.');
    vault.setFeeRecipient({ recipient: addr, updatedAt: new Date(now()).toISOString(), signature });
    res.json({ ok: true, recipient: addr });
  }));

  // Estatísticas do Adsterra pelo servidor: o token fica em ADSTERRA_TOKEN (variável do Render), nunca no navegador.
  app.get('/adm/adsterra', wrapA(async (req, res) => {
    if (!adsterraToken) throw new Error('Servidor sem ADSTERRA_TOKEN.');
    const { endpoint = 'stats', start_date, finish_date, group_by = 'date', domain, placement } = req.query;
    let url;
    if (endpoint === 'domains') url = `${ADSTERRA_BASE}/domains.json`;
    else if (endpoint === 'placements') { if (!/^\d+$/.test(String(domain))) throw new Error('domain inválido.'); url = `${ADSTERRA_BASE}/domain/${domain}/placements.json`; }
    else if (endpoint === 'stats') {
      const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d));
      if (!ok(start_date) || !ok(finish_date)) throw new Error('Datas devem ser AAAA-MM-DD.');
      if (!['date', 'placement', 'domain', 'country'].includes(group_by)) throw new Error('group_by inválido.');
      const q = new URLSearchParams({ start_date, finish_date }); q.append('group_by[]', group_by);
      if (domain !== undefined) { if (!/^\d+$/.test(String(domain))) throw new Error('domain inválido.'); q.set('domain', domain); }
      if (placement !== undefined) { if (!/^\d+$/.test(String(placement))) throw new Error('placement inválido.'); q.set('placement', placement); }
      url = `${ADSTERRA_BASE}/stats.json?${q}`;
    } else throw new Error('endpoint inválido.');
    const r = await fetchFn(url, { headers: { Accept: 'application/json', 'X-API-Key': adsterraToken }, signal: AbortSignal.timeout(15000) });
    const txt = await r.text(); let j; try { j = JSON.parse(txt); } catch { j = { bruto: txt.slice(0, 500) }; }
    res.status(r.ok ? 200 : 502).json(r.ok ? j : { erro: 'Adsterra respondeu HTTP ' + r.status, detalhe: j });
  }));

  // ---- /247: token do dono + limite de tentativas por IP ----
  const hits = new Map();
  app.use('/247', (req, res, next) => {
    if (!ownerToken || ownerToken.length < 24) return res.status(503).json({ erro: 'Servidor sem OWNER_TOKEN (mín. 24 caracteres): modo 24/7 desativado.' });
    const ip = req.ip, t = now(), arr = (hits.get(ip) || []).filter((x) => t - x < 60_000);
    arr.push(t); hits.set(ip, arr);
    if (arr.length > 60) return res.status(429).json({ erro: 'Muitas requisições. Aguarde um minuto.' });
    const h = req.headers.authorization || '';
    if (!h.startsWith('Bearer ') || !sameToken(h.slice(7), ownerToken)) return res.status(401).json({ erro: 'Token inválido.' });
    res.set('Cache-Control', 'no-store');
    next();
  });

  const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(400).json({ erro: e.message || 'erro' }); } };

  app.post('/247/hello', wrap(async (_q, res) => res.json(await newHello())));

  app.post('/247/pair', wrap(async (req, res) => {
    if (runner.armed()) throw new Error('Bot ligado: pare o 24/7 antes de trocar a carteira.');
    const { payload, reply } = await openRequest(req.body);
    const { pk, addr } = normalizePk(payload.pk);
    const k = await vault.create(pk, addr); // K aleatória; o servidor NÃO a guarda
    res.json(await reply({ addr, k }));
  }));

  app.post('/247/arm', wrap(async (req, res) => {
    const { payload, reply } = await openRequest(req.body);
    const { pk, addr } = await vault.open(payload.k);
    const fields = cleanFields(payload.fields);
    fields.tradePairSelect = 'ETH_USDT'; // automático: só ETH/USDT — ignora o par do manual
    const cfg = { fields, hg: estrategia247(), fee: payload.fee === true }; // hg do cliente é ignorado: estratégia travada
    if (payload.autoRearm === true) {
      if (!masterKeyValid) throw new Error('Este servidor não tem SERVER_MASTER_KEY válida: "reiniciar sozinho" indisponível. Configure SERVER_MASTER_KEY no Render com `openssl rand -base64 32`, reinicie o serviço e tente de novo — ou desmarque "Reiniciar sozinho" para ligar o bot sem ele.');
      await vault.saveRearm(payload.k, effectiveMasterKey);
    } else vault.clearRearm();
    vault.saveConfig(cfg);
    await runner.start(pk, cfg);
    res.json(await reply({ addr, armado: true }));
  }));

  app.post('/247/disarm', wrap(async (_q, res) => { await runner.stop(); vault.clearRearm(); res.json({ ok: true }); }));
  app.post('/247/wipe', wrap(async (_q, res) => { await runner.stop(); vault.wipe(); res.json({ ok: true }); }));

  app.get('/247/status', wrap(async (_q, res) => {
    const s = runner.snap || {};
    res.json({ pareado: vault.paired(), endereco: vault.address(), armado: runner.armed(), rodando: !!s.running, preco: s.price || null, saldo: s.balance ?? null,
      ordensHoje: s.trades ?? 0, pnlDia: s.pnlDia ?? 0, ultimoErro: runner.lastError || null, reiniciaSozinho: !!vault.read(vault.rearmFile), reiniciaSozinhoDisponivel: masterKeyValid, logs: logs.slice(0, 40) });
  }));

  return app;
}

async function main() {
  const dataDir = process.env.DATA_DIR || path.join(here, 'data');
  const appDir = process.env.APP_DIR || path.join(here, '../public/octocookie-app');
  const logs = [];
  const log = (m) => { const l = `${new Date().toISOString()} ${m}`; logs.unshift(l); if (logs.length > 200) logs.pop(); console.log(l); };
  const rpc = {}; if (process.env.RPC_URL_ETHEREUM) rpc.ethereum = process.env.RPC_URL_ETHEREUM;
  const vault = new Vault(dataDir);
  const runner = new Runner({ appDir, dataDir, rpc, log, feeSource: () => vault.feeRecipient()?.recipient || null });
  const masterKey = process.env.SERVER_MASTER_KEY || '';
  // Validação no boot (fail-fast no log, não no arranque): sem chave válida o
  // bot continua a funcionar normalmente, só "reiniciar sozinho" fica
  // indisponível — e o site passa a saber disso pelo /status e /247/status.
  if (!masterKey) log('AVISO: SERVER_MASTER_KEY ausente: "reiniciar sozinho" indisponível. Configure-a no Render com `openssl rand -base64 32` e reinicie o serviço para ativar o recurso.');
  else if (!isValidMasterKey(masterKey)) log('AVISO: SERVER_MASTER_KEY inválida (precisa ser base64 de 32 bytes, ex.: `openssl rand -base64 32`): "reiniciar sozinho" indisponível. Corrija o valor no Render e reinicie o serviço.');
  else log('SERVER_MASTER_KEY configurada: "reiniciar sozinho" disponível.');
  const tokenCfg = loadTokenConfig(process.env), tokenChain = new ChainService(tokenCfg), tokenStore = new TokenStore(dataDir);
  tokenChain.inspect().then((i) => log(i.ready ? `Token verificado: ${i.info.symbol} (${i.info.decimals} casas) em ${tokenCfg.contract}.` : 'Token DESABILITADO: ' + i.issues.join(' | ')));
  const app = createApp({ token: { cfg: tokenCfg, chain: tokenChain, store: tokenStore }, vault, runner, ownerToken: process.env.OWNER_TOKEN || '', masterKey, adminToken: process.env.ADMIN_TOKEN || '', adminUids: parseList(process.env.ADMIN_UIDS), adminEmails: parseList(process.env.ADMIN_EMAILS || DEFAULT_ADMIN_EMAIL).map((e) => e.toLowerCase()), verifyIdToken: createFirebaseVerifier({ projectId: process.env.FIREBASE_PROJECT_ID || 'octo-10d4f' }), adsterraToken: process.env.ADSTERRA_TOKEN || '', origins: process.env.ALLOWED_ORIGINS || '*', logs });
  const port = process.env.PORT || 3000;
  app.listen(port, () => log(`Servidor 24/7 na porta ${port}. Carteira pareada: ${vault.address() || 'nenhuma'}.`));
  if (!process.env.OWNER_TOKEN) log('OWNER_TOKEN ausente: rotas /247 desativadas.');
  log('Painel /adm.html: login único ' + (process.env.ADMIN_EMAILS || DEFAULT_ADMIN_EMAIL) + (process.env.ADMIN_UIDS ? ' + UIDs configurados' : '') + '.');

  // reinício sozinho (só se o usuário optou por isso e o servidor tem SERVER_MASTER_KEY)
  const k = await vault.loadRearm(masterKey);
  if (k && vault.paired()) {
    try { const { pk } = await vault.open(k); await runner.start(pk, vault.loadConfig() || {}); log('Bot religado automaticamente após reinício.'); }
    catch (e) { log('Falha ao religar sozinho: ' + e.message); }
  } else if (vault.paired()) log('Carteira pareada, bot TRANCADO: aguardando a chave K (abra o site e a página reenvia).');

  const bye = async (s) => { log(s + ': parando o bot...'); try { await runner.stop(); } catch {} process.exit(0); };
  process.on('SIGINT', () => bye('SIGINT')); process.on('SIGTERM', () => bye('SIGTERM'));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e); process.exit(1); });
