/**
 * OctoCookie — Analisador de Investimentos (aba dentro do Cryptex).
 *
 * Conteúdo educacional — não é recomendação de compra ou venda.
 * Fontes de dados, nesta ordem: (1) /api/quote (Yahoo via servidor);
 * (2) Stooq CSV direto do navegador; (3) série simulada determinística,
 * sempre rotulada como demonstração.
 * A IA usada aqui é a Jertruge (/jertruge/api/chat, modo tecnico), com o
 * mesmo formato de payload do Técnico de IA. Nunca são enviados seed,
 * senha ou chave privada — a aba nem tem campo para isso.
 */
(function () {
  'use strict';

  /* ================= funções puras (testáveis) ================= */

  function hashSeed(str) {
    var h = 2166136261 >>> 0;
    var s = String(str || '').toUpperCase();
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function mean(arr) {
    if (!arr || !arr.length) return NaN;
    var s = 0, n = 0;
    for (var i = 0; i < arr.length; i++) {
      if (typeof arr[i] === 'number' && isFinite(arr[i])) { s += arr[i]; n++; }
    }
    return n ? s / n : NaN;
  }

  function stddev(arr) {
    if (!arr || arr.length < 2) return NaN;
    var m = mean(arr);
    var s = 0, n = 0;
    for (var i = 0; i < arr.length; i++) {
      if (typeof arr[i] === 'number' && isFinite(arr[i])) { s += (arr[i] - m) * (arr[i] - m); n++; }
    }
    return n > 1 ? Math.sqrt(s / (n - 1)) : NaN;
  }

  function sma(values, period) {
    var out = new Array(values.length).fill(null);
    for (var i = period - 1; i < values.length; i++) {
      var s = 0, ok = true;
      for (var j = i - period + 1; j <= i; j++) {
        if (typeof values[j] !== 'number' || !isFinite(values[j])) { ok = false; break; }
        s += values[j];
      }
      if (ok) out[i] = s / period;
    }
    return out;
  }

  function ema(values, period) {
    var out = new Array(values.length).fill(null);
    var k = 2 / (period + 1);
    var prev = null;
    for (var i = 0; i < values.length; i++) {
      var v = values[i];
      if (typeof v !== 'number' || !isFinite(v)) continue;
      if (prev === null) {
        // semeia com a SMA do primeiro período completo
        if (i >= period - 1) prev = mean(values.slice(i - period + 1, i + 1));
        else continue;
      } else {
        prev = v * k + prev * (1 - k);
      }
      out[i] = prev;
    }
    return out;
  }

  function rsiSeries(closes, period) {
    period = period || 14;
    var out = new Array(closes.length).fill(null);
    var gains = [], losses = [];
    for (var i = 1; i < closes.length; i++) {
      var d = closes[i] - closes[i - 1];
      gains.push(Math.max(d, 0));
      losses.push(Math.max(-d, 0));
      if (i >= period) {
        var g = mean(gains.slice(-period));
        var l = mean(losses.slice(-period));
        out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
      }
    }
    return out;
  }

  function rsi(closes, period) {
    var s = rsiSeries(closes, period || 14);
    for (var i = s.length - 1; i >= 0; i--) if (s[i] !== null) return s[i];
    return null;
  }

  function macd(closes) {
    var e12 = ema(closes, 12), e26 = ema(closes, 26);
    var line = closes.map(function (_, i) {
      return (e12[i] === null || e26[i] === null) ? null : e12[i] - e26[i];
    });
    var vals = line.filter(function (v) { return v !== null; });
    var sig = ema(vals, 9);
    var sigFull = new Array(closes.length).fill(null);
    var idx = 0;
    for (var i = 0; i < closes.length; i++) {
      if (line[i] !== null) { sigFull[i] = sig[idx] === undefined ? null : sig[idx]; idx++; }
    }
    var last = null, lastSig = null, lastHist = null;
    for (var j = closes.length - 1; j >= 0; j--) {
      if (line[j] !== null && last === null) last = line[j];
      if (sigFull[j] !== null && lastSig === null) lastSig = sigFull[j];
      if (last !== null && lastSig !== null) break;
    }
    if (last !== null && lastSig !== null) lastHist = last - lastSig;
    return { line: last, signal: lastSig, histogram: lastHist, lineSeries: line, signalSeries: sigFull };
  }

  function bollinger(closes, period, mult) {
    period = period || 20; mult = mult || 2;
    if (closes.length < period) return { mid: null, upper: null, lower: null, pctB: null };
    var w = closes.slice(-period);
    var m = mean(w), sd = stddev(w);
    var upper = m + mult * sd, lower = m - mult * sd;
    var last = closes[closes.length - 1];
    return { mid: m, upper: upper, lower: lower, pctB: upper === lower ? 0.5 : (last - lower) / (upper - lower) };
  }

  function atr(candles, period) {
    period = period || 14;
    if (!candles || candles.length < 2) return null;
    var trs = [];
    for (var i = 1; i < candles.length; i++) {
      var c = candles[i], p = candles[i - 1];
      trs.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
    }
    var w = trs.slice(-period);
    return w.length ? mean(w) : null;
  }

  function dailyReturns(closes) {
    var r = [];
    for (var i = 1; i < closes.length; i++) {
      if (closes[i - 1]) r.push(closes[i] / closes[i - 1] - 1);
    }
    return r;
  }

  function maxDrawdown(series) {
    var peak = -Infinity, maxDd = 0;
    for (var i = 0; i < series.length; i++) {
      if (series[i] > peak) peak = series[i];
      if (peak > 0) maxDd = Math.min(maxDd, series[i] / peak - 1);
    }
    return maxDd; // negativo ou 0
  }

  function cagr(closes) {
    if (closes.length < 2) return null;
    var total = closes[closes.length - 1] / closes[0] - 1;
    var years = (closes.length - 1) / 252;
    if (years <= 0) return total;
    return Math.pow(1 + total, 1 / years) - 1;
  }

  function sharpe(closes) {
    var r = dailyReturns(closes);
    if (r.length < 2) return null;
    var m = mean(r), sd = stddev(r);
    if (!sd) return null;
    return (m / sd) * Math.sqrt(252); // taxa livre de risco = 0, por transparência
  }

  function sortino(closes) {
    var r = dailyReturns(closes);
    if (r.length < 2) return null;
    var m = mean(r);
    var down = r.filter(function (x) { return x < 0; });
    if (!down.length) return null;
    var ds = Math.sqrt(down.reduce(function (a, x) { return a + x * x; }, 0) / down.length);
    if (!ds) return null;
    return (m / ds) * Math.sqrt(252);
  }

  function betaCorr(asset, bench) {
    if (!asset || !bench || asset.length < 10 || bench.length < 10) return { beta: null, correlation: null };
    var n = Math.min(asset.length, bench.length);
    var a = asset.slice(-n), b = bench.slice(-n);
    var ra = dailyReturns(a), rb = dailyReturns(b);
    var m = Math.min(ra.length, rb.length);
    ra = ra.slice(-m); rb = rb.slice(-m);
    var ma = mean(ra), mb = mean(rb);
    var cov = 0, va = 0, vb = 0;
    for (var i = 0; i < m; i++) {
      cov += (ra[i] - ma) * (rb[i] - mb);
      va += (ra[i] - ma) * (ra[i] - ma);
      vb += (rb[i] - mb) * (rb[i] - mb);
    }
    if (!va || !vb) return { beta: null, correlation: null };
    return { beta: cov / vb, correlation: cov / Math.sqrt(va * vb) };
  }

  function backtest(closes, capital, riskPct) {
    capital = capital || 10000;
    riskPct = (riskPct === undefined || riskPct === null) ? 1 : riskPct;
    var s20 = sma(closes, 20), s50 = sma(closes, 50), r = rsiSeries(closes, 14);
    var equity = [capital], inPos = false, entry = 0, entryIdx = 0;
    var trades = [], wins = 0, closed = 0;
    for (var i = 1; i < closes.length; i++) {
      var eq = equity[equity.length - 1];
      if (inPos) eq = eq * (closes[i] / closes[i - 1]);
      equity.push(eq);
      if (s20[i] === null || s50[i] === null || r[i] === null) continue;
      // Regra: tendência + RSI — compra quando o preço cruza para cima da SMA50,
      // ou quando está acima da SMA50 com RSI < 70 (evita comprar sobrecomprado);
      // vende quando o preço cai abaixo da SMA20 ou o RSI passa de 75.
      // No primeiro dia em que a SMA50 existe, o preço já pode estar acima dela:
      // conta como cruzamento, senão a regra nunca entraria numa alta já formada.
      var cruzouSma50 = (s50[i - 1] === null && closes[i] > s50[i]) ||
        (s50[i - 1] !== null && closes[i - 1] <= s50[i - 1] && closes[i] > s50[i]);
      if (!inPos && closes[i] > s50[i] && (cruzouSma50 || r[i] < 70)) {
        inPos = true; entry = closes[i]; entryIdx = i;
      } else if (inPos && (closes[i] < s20[i] || r[i] > 75)) {
        inPos = false;
        var ret = closes[i] / entry - 1;
        closed++;
        if (ret > 0) wins++;
        trades.push({ entrada: entryIdx, saida: i, precoEntrada: entry, precoSaida: closes[i], retorno: ret });
      }
    }
    if (inPos) {
      var retOpen = closes[closes.length - 1] / entry - 1;
      trades.push({ entrada: entryIdx, saida: closes.length - 1, precoEntrada: entry, precoSaida: closes[closes.length - 1], retorno: retOpen, aberta: true });
    }
    var finalEq = equity[equity.length - 1];
    return {
      capitalInicial: capital,
      capitalFinal: finalEq,
      roi: finalEq / capital - 1,
      drawdownMax: maxDrawdown(equity),
      trades: trades.length,
      acertos: closed ? wins / closed : null,
      tradesFechados: closed,
      equity: equity,
      listaTrades: trades.slice(-10),
      riscoPorOperacao: riskPct
    };
  }

  function buyHold(closes, capital) {
    capital = capital || 10000;
    if (closes.length < 2) return { roi: 0, capitalFinal: capital };
    var roi = closes[closes.length - 1] / closes[0] - 1;
    return { roi: roi, capitalFinal: capital * (1 + roi) };
  }

  function scoreFactors(ind) {
    // ind: {trend, rsi, macdHist, pctB, volRatio, volAnual}
    function leitura(v, bom, meio) {
      if (v >= bom) return 'favorável';
      if (v >= meio) return 'neutro';
      return 'desfavorável';
    }
    var f = [];
    var trend = ind.trend || 0; // preço/SMA50 - 1, em %
    var sTrend = trend > 2 ? 85 : trend > 0 ? 65 : trend > -2 ? 45 : 25;
    f.push({ nome: 'Tendência (preço vs SMA50)', peso: 30, score: sTrend, leitura: leitura(sTrend, 65, 45), detalhe: (trend >= 0 ? '+' : '') + trend.toFixed(1) + '% acima da SMA50' });
    var r = ind.rsi;
    var sRsi = r === null ? 50 : (r >= 40 && r <= 60 ? 85 : r >= 30 && r < 40 ? 65 : r > 60 && r <= 70 ? 60 : r > 70 ? 30 : 40);
    f.push({ nome: 'RSI(14)', peso: 20, score: sRsi, leitura: leitura(sRsi, 65, 45), detalhe: r === null ? 'sem dados' : 'RSI ' + r.toFixed(1) + (r > 70 ? ' — sobrecomprado' : r < 30 ? ' — sobrevendido' : ' — zona neutra') });
    var mh = ind.macdHist;
    var sMacd = mh === null ? 50 : mh > 0 ? 80 : 55;
    f.push({ nome: 'MACD (histograma)', peso: 15, score: sMacd, leitura: leitura(sMacd, 65, 45), detalhe: mh === null ? 'sem dados' : mh > 0 ? 'histograma positivo' : 'histograma negativo' });
    var pb = ind.pctB;
    var sBol = pb === null ? 50 : (pb >= 0.2 && pb <= 0.8 ? 80 : pb > 0.8 ? 50 : 60);
    f.push({ nome: 'Bollinger (%B)', peso: 15, score: sBol, leitura: leitura(sBol, 65, 45), detalhe: pb === null ? 'sem dados' : '%B ' + pb.toFixed(2) + (pb > 0.8 ? ' — perto da banda superior' : pb < 0.2 ? ' — perto da banda inferior' : ' — dentro das bandas') });
    var vr = ind.volRatio;
    var sVol = vr === null ? 50 : vr > 1.3 ? 80 : vr > 0.8 ? 65 : 45;
    f.push({ nome: 'Volume (último vs média 20d)', peso: 10, score: sVol, leitura: leitura(sVol, 65, 45), detalhe: vr === null ? 'sem dados' : vr.toFixed(2) + 'x a média' });
    var va = ind.volAnual;
    var sVola = va === null ? 50 : va < 0.2 ? 80 : va < 0.4 ? 60 : 30;
    f.push({ nome: 'Volatilidade anualizada', peso: 10, score: sVola, leitura: leitura(sVola, 65, 45), detalhe: va === null ? 'sem dados' : (va * 100).toFixed(1) + '% ao ano' });
    var total = 0;
    f.forEach(function (x) { total += x.score * x.peso / 100; });
    return { fatores: f, score: Math.round(total) };
  }

  function dayPlan(last, atrValue, score) {
    if (!last || !atrValue) return null;
    var stopDist = 1.5 * atrValue;
    var entrada = last;
    var stop = entrada - stopDist;
    var alvo1 = entrada + 1 * atrValue;
    var alvo2 = entrada + 2 * atrValue;
    return {
      entrada: entrada, stop: stop, alvo1: alvo1, alvo2: alvo2,
      riscoRetorno1: (alvo1 - entrada) / (entrada - stop),
      riscoRetorno2: (alvo2 - entrada) / (entrada - stop),
      viés: (score === null || score === undefined) ? 'neutro' : score >= 60 ? 'comprador' : score <= 40 ? 'vendedor' : 'neutro'
    };
  }

  function positionSize(riskAmount, entry, stop) {
    var dist = Math.abs(entry - stop);
    if (!riskAmount || !dist) return null;
    return riskAmount / dist; // quantidade de ações
  }

  var BASE_PRICE = {
    AAPL: 250, MSFT: 500, NVDA: 180, TSLA: 340, AMZN: 220, GOOGL: 200, META: 650,
    PETR4: 38, VALE3: 62, ITUB4: 34, BBAS3: 26, BOVA11: 130, SPY: 600
  };

  function simulatedSeries(symbol, n) {
    n = n || 126;
    var rnd = mulberry32(hashSeed(symbol));
    var base = BASE_PRICE[String(symbol || '').toUpperCase()] || 100;
    var price = base * (0.85 + rnd() * 0.1);
    var candles = [];
    var t0 = Date.now() - n * 86400000;
    for (var i = 0; i < n; i++) {
      var drift = 0.0004 + (rnd() - 0.5) * 0.002;
      var shock = (rnd() - 0.5) * 0.036;
      var open = price;
      var close = open * (1 + drift + shock);
      var high = Math.max(open, close) * (1 + rnd() * 0.008);
      var low = Math.min(open, close) * (1 - rnd() * 0.008);
      candles.push({ t: t0 + i * 86400000, o: open, h: high, l: low, c: close, v: Math.round(1000000 + rnd() * 4000000) });
      price = close;
    }
    return candles;
  }

  function intradaySim(last, atrValue, seedStr) {
    var rnd = mulberry32(hashSeed(seedStr || 'intraday'));
    var bars = [];
    var price = last;
    var step = atrValue ? atrValue / Math.sqrt(78) * 0.6 : last * 0.002;
    for (var i = 0; i < 78; i++) {
      var open = price;
      var close = open + (rnd() - 0.48) * step * 2;
      bars.push({ t: i, o: open, h: Math.max(open, close) + rnd() * step, l: Math.min(open, close) - rnd() * step, c: close, v: Math.round(50000 + rnd() * 200000) });
      price = close;
    }
    return bars;
  }

  function computeAll(candles, benchCloses) {
    var closes = candles.map(function (c) { return c.c; });
    var vols = candles.map(function (c) { return c.v || 0; });
    var s20 = sma(closes, 20), s50 = sma(closes, 50);
    var last = closes[closes.length - 1];
    var lastS20 = s20[s20.length - 1], lastS50 = s50[s50.length - 1];
    var r = rsi(closes, 14);
    var m = macd(closes);
    var b = bollinger(closes, 20, 2);
    var a = atr(candles, 14);
    var rets = dailyReturns(closes);
    var volAnual = rets.length > 1 ? stddev(rets) * Math.sqrt(252) : null;
    var volAvg = vols.length >= 20 ? mean(vols.slice(-20)) : null;
    var volRatio = (volAvg && vols[vols.length - 1]) ? vols[vols.length - 1] / volAvg : null;
    var bc = betaCorr(closes, benchCloses || []);
    var trendPct = (lastS50 !== null && lastS50) ? (last / lastS50 - 1) * 100 : 0;
    var sc = scoreFactors({ trend: trendPct, rsi: r, macdHist: m.histogram, pctB: b.pctB, volRatio: volRatio, volAnual: volAnual });
    return {
      closes: closes, last: last, sma20: lastS20, sma50: lastS50,
      rsi: r, macd: m, bollinger: b, atr: a,
      retornoPeriodo: closes.length > 1 ? closes[closes.length - 1] / closes[0] - 1 : 0,
      roi: closes.length > 1 ? closes[closes.length - 1] / closes[0] - 1 : 0,
      cagr: cagr(closes), volatilidadeAnual: volAnual,
      sharpe: sharpe(closes), sortino: sortino(closes),
      beta: bc.beta, correlacao: bc.correlation,
      drawdownMax: maxDrawdown(closes),
      volRatio: volRatio, trendPct: trendPct,
      score: sc.score, fatores: sc.fatores,
      sma20Series: s20, sma50Series: s50, rsiSeries: rsiSeries(closes, 14)
    };
  }

  function localAnalysis(symbol, ind, sourceLabel) {
    var linhas = [];
    linhas.push('Análise local de ' + symbol + ' (' + sourceLabel + '). Conteúdo educacional — não é recomendação de compra ou venda.');
    linhas.push('Preço atual: ' + (ind.last !== null && ind.last !== undefined ? ind.last.toFixed(2) : '—') +
      '. RSI(14): ' + (ind.rsi === null ? '—' : ind.rsi.toFixed(1)) +
      '. Tendência: preço ' + (ind.trendPct >= 0 ? '+' : '') + ind.trendPct.toFixed(1) + '% em relação à SMA50.' +
      ' Score de fatores: ' + ind.score + '/100.');
    linhas.push('MACD: histograma ' + (ind.macd.histogram === null ? 'sem dados' : ind.macd.histogram > 0 ? 'positivo' : 'negativo') +
      '. Bollinger: %B ' + (ind.bollinger.pctB === null ? '—' : ind.bollinger.pctB.toFixed(2)) +
      '. Volatilidade anualizada: ' + (ind.volatilidadeAnual === null ? '—' : (ind.volatilidadeAnual * 100).toFixed(1) + '%') +
      '. Beta vs benchmark: ' + (ind.beta === null ? '—' : ind.beta.toFixed(2)) +
      '. Drawdown máximo no período: ' + (ind.drawdownMax * 100).toFixed(1) + '%.');
    linhas.push('Maiores riscos: volatilidade, drawdown e mudança de tendência. Estude diversificação, horizonte e tamanho de posição antes de qualquer decisão.');
    return linhas.join('\n\n');
  }

  /* ================= busca de dados ================= */

  var SUGGESTIONS = ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'GOOGL', 'META', 'PETR4', 'VALE3', 'ITUB4', 'BBAS3', 'BOVA11'];
  /* Ações por região: o Analisador é uma aba separada e mostra primeiro as
     ações da bolsa da região do usuário (idioma + fuso horário do navegador,
     sem pedir localização e sem ler a carteira do Cryptex). */
  var REGIONS = {
    Brasil: { label: 'Brasil · B3', tickers: ['PETR4', 'VALE3', 'ITUB4', 'BBAS3', 'BOVA11', 'ABEV3', 'MGLU3', 'WEGE3'], padrao: 'PETR4' },
    EUA: { label: 'EUA · NYSE/Nasdaq', tickers: ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'GOOGL', 'META', 'SPY'], padrao: 'AAPL' }
  };
  function detectRegion(hints) {
    var lang = '', tz = '';
    try { lang = (hints && hints.language) || (typeof navigator !== 'undefined' && navigator.language) || ''; } catch (e) {}
    try { tz = (hints && hints.timeZone) || (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) || ''; } catch (e) {}
    if (/^pt([-_]BR)?$/i.test(lang) || /Sao_Paulo|America\/(Fortaleza|Recife|Manaus|Belem|Bahia|Cuiaba|Porto_Velho|Boa_Vista|Rio_Branco|Noronha)/i.test(tz)) return 'Brasil';
    return 'EUA';
  }
  function orderedSuggestions(region) {
    var first = REGIONS[region] ? REGIONS[region].tickers : REGIONS.EUA.tickers;
    var other = region === 'Brasil' ? REGIONS.EUA.tickers : REGIONS.Brasil.tickers;
    var out = first.concat(other);
    SUGGESTIONS.forEach(function (s) { if (out.indexOf(s) === -1) out.push(s); });
    return out;
  }
  var BENCHMARK = { B3: 'BOVA11', EUA: 'SPY' };

  function isB3(symbol) {
    return /^[A-Z]{4}\d{1,2}$/.test(String(symbol || '').toUpperCase());
  }

  function stooqSymbol(symbol) {
    var s = String(symbol || '').toUpperCase();
    return isB3(s) ? s.toLowerCase() + '.sa' : s.toLowerCase() + '.us';
  }

  function normalizeYahoo(json) {
    if (!json || !json.closes || !json.closes.length) return null;
    var candles = json.closes
      .filter(function (c) { return typeof c.c === 'number' && isFinite(c.c); })
      .map(function (c) { return { t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v || 0 }; });
    if (candles.length < 30) return null;
    return { symbol: json.symbol, name: json.name || json.symbol, price: json.price || candles[candles.length - 1].c, currency: json.currency || 'USD', candles: candles, source: 'yahoo' };
  }

  async function fetchApiQuote(symbol) {
    var res = await fetch('/api/quote?symbol=' + encodeURIComponent(symbol));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var json = await res.json();
    if (json && json.error) throw new Error(json.error);
    return normalizeYahoo(json);
  }

  function parseStooqCsv(text, symbol) {
    var lines = String(text || '').trim().split(/\r?\n/);
    if (lines.length < 30) return null;
    var candles = [];
    for (var i = 1; i < lines.length; i++) {
      var p = lines[i].split(',');
      if (p.length < 6) continue;
      var c = parseFloat(p[4]);
      if (!isFinite(c)) continue;
      candles.push({ t: Date.parse(p[0]), o: parseFloat(p[1]), h: parseFloat(p[2]), l: parseFloat(p[3]), c: c, v: parseFloat(p[5]) || 0 });
    }
    if (candles.length < 30) return null;
    candles = candles.slice(-180);
    return { symbol: String(symbol).toUpperCase(), name: String(symbol).toUpperCase(), price: candles[candles.length - 1].c, currency: isB3(symbol) ? 'BRL' : 'USD', candles: candles, source: 'stooq' };
  }

  async function fetchStooq(symbol) {
    var res = await fetch('https://stooq.com/q/d/l/?s=' + encodeURIComponent(stooqSymbol(symbol)) + '&i=d');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var text = await res.text();
    return parseStooqCsv(text, symbol);
  }

  async function fetchSeriesNoBench(symbol) {
    var lastErr = null;
    try {
      var q = await fetchApiQuote(symbol);
      if (q) return q;
    } catch (e) { lastErr = e; }
    try {
      var s = await fetchStooq(symbol);
      if (s) return s;
    } catch (e) { lastErr = e; }
    var candles = simulatedSeries(symbol, 126);
    return { symbol: String(symbol).toUpperCase(), name: String(symbol).toUpperCase(), price: candles[candles.length - 1].c, currency: isB3(symbol) ? 'BRL' : 'USD', candles: candles, source: 'simulado', error: lastErr ? String(lastErr.message || lastErr) : null };
  }

  function sourceLabel(source) {
    if (source === 'yahoo') return 'Yahoo Finance (via servidor OctoCookie)';
    if (source === 'stooq') return 'Stooq (direto do navegador)';
    return 'Demonstração — dados simulados, não são cotações ao vivo';
  }

  /* ================= estado e UI ================= */

  var state = { symbol: 'AAPL', region: 'EUA', data: null, bench: null, analysis: null, charts: {}, loaded: false, iaSession: null };

  function renderChips() {
    var box = $('an-chips');
    if (!box) return;
    var list = orderedSuggestions(state.region);
    box.innerHTML = '';
    list.forEach(function (s) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'an-chip';
      b.setAttribute('data-an-ticker', s);
      b.textContent = s + (isB3(s) ? ' · B3' : ' · EUA');
      b.addEventListener('click', function () { loadTicker(s); });
      box.appendChild(b);
    });
    setText('an-regiao', 'Mostrando primeiro as ações da sua região: ' + REGIONS[state.region].label + '. Toque em outro chip para analisar qualquer ação, de qualquer bolsa.');
  }

  function applyRegion(region) {
    state.region = REGIONS[region] ? region : 'EUA';
    state.symbol = REGIONS[state.region].padrao;
    var inp = $('an-ticker'); if (inp) inp.value = state.symbol;
    renderChips();
  }

  function $(id) { return document.getElementById(id); }
  function fmt(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: digits === undefined ? 2 : digits, maximumFractionDigits: digits === undefined ? 2 : digits });
  }
  function fmtPct(v, digits) {
    if (v === null || v === undefined || !isFinite(v)) return '—';
    return (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: digits === undefined ? 1 : digits, maximumFractionDigits: digits === undefined ? 1 : digits }) + '%';
  }
  function setText(id, txt) { var el = $(id); if (el) el.textContent = txt; }
  function setHtml(id, html) { var el = $(id); if (el) el.innerHTML = html; }

  function destroyChart(key) {
    if (state.charts[key]) { try { state.charts[key].destroy(); } catch (e) {} state.charts[key] = null; }
  }

  function drawCharts() {
    if (!state.data || !window.Chart) return;
    var candles = state.data.candles;
    var labels = candles.map(function (c) {
      var d = new Date(c.t);
      return isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    });
    var closes = candles.map(function (c) { return c.c; });
    var ctx = $('an-chart-preco');
    if (ctx) {
      destroyChart('preco');
      state.charts.preco = new Chart(ctx, {
        type: 'line',
        data: { labels: labels, datasets: [
          { label: 'Preço', data: closes, borderColor: '#ff8a1f', backgroundColor: 'rgba(255,138,31,.12)', fill: true, pointRadius: 0, borderWidth: 2 },
          { label: 'SMA20', data: state.analysis.sma20Series, borderColor: '#2a6fb0', pointRadius: 0, borderWidth: 1.5, spanGaps: true },
          { label: 'SMA50', data: state.analysis.sma50Series, borderColor: '#1f8a5b', pointRadius: 0, borderWidth: 1.5, spanGaps: true }
        ]},
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { x: { ticks: { maxTicksLimit: 8, font: { size: 10 } } }, y: { ticks: { font: { size: 10 } } } } }
      });
    }
    var ctxR = $('an-chart-rsi');
    if (ctxR) {
      destroyChart('rsi');
      state.charts.rsi = new Chart(ctxR, {
        type: 'line',
        data: { labels: labels, datasets: [
          { label: 'RSI(14)', data: state.analysis.rsiSeries, borderColor: '#7a5f4b', pointRadius: 0, borderWidth: 2 },
          { label: '70', data: labels.map(function () { return 70; }), borderColor: '#d23a22', borderDash: [4, 4], pointRadius: 0, borderWidth: 1 },
          { label: '30', data: labels.map(function () { return 30; }), borderColor: '#1f8a5b', borderDash: [4, 4], pointRadius: 0, borderWidth: 1 }
        ]},
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { y: { min: 0, max: 100, ticks: { font: { size: 10 } } }, x: { ticks: { maxTicksLimit: 8, font: { size: 10 } } } } }
      });
    }
  }

  function renderOverview() {
    var a = state.analysis, d = state.data;
    if (!a || !d) return;
    setText('an-preco', fmt(d.price) + ' ' + (d.currency || ''));
    setText('an-variacao', fmtPct(a.retornoPeriodo));
    setText('an-fonte', 'Fonte: ' + sourceLabel(d.source));
    setText('an-score', a.score + '/100');
    setText('an-score-txt', a.score >= 65 ? 'Leitura geral favorável' : a.score >= 45 ? 'Leitura geral neutra' : 'Leitura geral desfavorável — cautela redobrada');
    var metrics = [
      ['RSI(14)', a.rsi === null ? '—' : fmt(a.rsi, 1)],
      ['SMA20', a.sma20 === null ? '—' : fmt(a.sma20)],
      ['SMA50', a.sma50 === null ? '—' : fmt(a.sma50)],
      ['MACD', a.macd.line === null ? '—' : fmt(a.macd.line, 3)],
      ['Bollinger %B', a.bollinger.pctB === null ? '—' : fmt(a.bollinger.pctB, 2)],
      ['ATR(14)', a.atr === null ? '—' : fmt(a.atr)],
      ['Volatilidade anual', fmtPct(a.volatilidadeAnual)],
      ['ROI no período', fmtPct(a.roi)],
      ['CAGR', fmtPct(a.cagr)],
      ['Sharpe', a.sharpe === null ? '—' : fmt(a.sharpe, 2)],
      ['Sortino', a.sortino === null ? '—' : fmt(a.sortino, 2)],
      ['Beta', a.beta === null ? '—' : fmt(a.beta, 2)],
      ['Correlação', a.correlacao === null ? '—' : fmt(a.correlacao, 2)],
      ['Drawdown máx.', fmtPct(a.drawdownMax)],
      ['Volume vs média', a.volRatio === null ? '—' : fmt(a.volRatio, 2) + 'x']
    ];
    setHtml('an-metricas', metrics.map(function (m) {
      return '<div class="metric"><div class="label">' + m[0] + '</div><div class="value">' + m[1] + '</div></div>';
    }).join(''));
    setHtml('an-fatores', a.fatores.map(function (f) {
      var cls = f.leitura === 'favorável' ? 'an-fav' : f.leitura === 'desfavorável' ? 'an-des' : 'an-neu';
      return '<div class="an-fator"><div><b>' + f.nome + '</b><span>' + f.detalhe + ' · peso ' + f.peso + '%</span></div><b class="' + cls + '">' + f.score + ' · ' + f.leitura + '</b></div>';
    }).join(''));
    setText('an-benchmark', state.bench ? ('Benchmark ' + state.bench.symbol + ': beta ' + (a.beta === null ? '—' : fmt(a.beta, 2)) + ' · correlação ' + (a.correlacao === null ? '—' : fmt(a.correlacao, 2))) : 'Benchmark indisponível — beta e correlação mostrados como “—”.');
    drawCharts();
    renderDayTrade();
    renderSimulator();
    renderIaResumo();
  }

  function renderDayTrade() {
    var a = state.analysis, d = state.data;
    if (!a || !d) return;
    var plan = dayPlan(d.price, a.atr, a.score);
    if (!plan) { setHtml('an-plano', '<p class="an-note">Sem ATR suficiente para montar o plano do dia.</p>'); return; }
    var risco = parseFloat(($('an-risco-dia') && $('an-risco-dia').value) || '100') || 100;
    var qtd = positionSize(risco, plan.entrada, plan.stop);
    setHtml('an-plano',
      '<div class="an-plan">' +
      '<div><span>Viés do dia</span><b>' + plan.viés + '</b></div>' +
      '<div><span>Entrada de referência</span><b>' + fmt(plan.entrada) + '</b></div>' +
      '<div><span>Stop (1,5 × ATR)</span><b>' + fmt(plan.stop) + '</b></div>' +
      '<div><span>Alvo 1 (1 × ATR)</span><b>' + fmt(plan.alvo1) + '</b></div>' +
      '<div><span>Alvo 2 (2 × ATR)</span><b>' + fmt(plan.alvo2) + '</b></div>' +
      '<div><span>Risco / retorno (alvo 1)</span><b>' + fmt(plan.riscoRetorno1, 2) + '</b></div>' +
      '<div><span>Tamanho da posição (risco R$ ' + fmt(risco, 0) + ')</span><b>' + (qtd === null ? '—' : Math.floor(qtd) + ' ações') + '</b></div>' +
      '</div>' +
      '<p class="an-note">Plano calculado a partir do último fechamento + ATR(14). Não é ordem nem recomendação: day trade tem risco alto e pode gerar perda rápida.</p>');
    var ctx = $('an-chart-intraday');
    if (ctx && window.Chart) {
      destroyChart('intra');
      var bars = intradaySim(d.price, a.atr, d.symbol + '-intra');
      state.charts.intra = new Chart(ctx, {
        type: 'line',
        data: { labels: bars.map(function (_, i) { return (i * 5) + ' min'; }), datasets: [{ label: 'Intraday 5min (simulado)', data: bars.map(function (b) { return b.c; }), borderColor: '#ff8a1f', pointRadius: 0, borderWidth: 2, fill: true, backgroundColor: 'rgba(255,138,31,.10)' }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { x: { ticks: { maxTicksLimit: 8, font: { size: 10 } } }, y: { ticks: { font: { size: 10 } } } } }
      });
    }
  }

  function renderSimulator() {
    var d = state.data;
    if (!d) return;
    var capital = parseFloat(($('an-cap-inicial') && $('an-cap-inicial').value) || '10000') || 10000;
    var risco = parseFloat(($('an-risco-op') && $('an-risco-op').value) || '1') || 1;
    var closes = d.candles.map(function (c) { return c.c; });
    var bt = backtest(closes, capital, risco);
    var bh = buyHold(closes, capital);
    setHtml('an-sim-res',
      '<div class="an-plan">' +
      '<div><span>Estratégia tendência + RSI</span><b>' + fmtPct(bt.roi) + ' ROI</b></div>' +
      '<div><span>Buy &amp; hold no período</span><b>' + fmtPct(bh.roi) + ' ROI</b></div>' +
      '<div><span>Patrimônio final (estratégia)</span><b>R$ ' + fmt(bt.capitalFinal, 0) + '</b></div>' +
      '<div><span>Drawdown máximo</span><b>' + fmtPct(bt.drawdownMax) + '</b></div>' +
      '<div><span>Trades</span><b>' + bt.trades + ' (' + bt.tradesFechados + ' fechados)</b></div>' +
      '<div><span>Taxa de acerto</span><b>' + (bt.acertos === null ? '—' : fmtPct(bt.acertos)) + '</b></div>' +
      '</div>' +
      '<p class="an-note">Backtest sobre os fechamentos buscados (' + d.candles.length + ' pregões). Resultado passado não garante resultado futuro.</p>');
    var ctx = $('an-chart-patrimonio');
    if (ctx && window.Chart) {
      destroyChart('patr');
      var labels = d.candles.map(function (c) {
        var dt = new Date(c.t);
        return isNaN(dt.getTime()) ? '' : dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      });
      var bhEq = closes.map(function (c) { return capital * c / closes[0]; });
      state.charts.patr = new Chart(ctx, {
        type: 'line',
        data: { labels: labels, datasets: [
          { label: 'Estratégia', data: bt.equity, borderColor: '#ff8a1f', pointRadius: 0, borderWidth: 2 },
          { label: 'Buy & hold', data: bhEq, borderColor: '#2a6fb0', pointRadius: 0, borderWidth: 1.5 }
        ]},
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { x: { ticks: { maxTicksLimit: 8, font: { size: 10 } } }, y: { ticks: { font: { size: 10 } } } } }
      });
    }
    setHtml('an-trades', bt.listaTrades.length ? bt.listaTrades.map(function (t) {
      return '<div class="an-fator"><div><b>Entrada ' + fmt(t.precoEntrada) + ' → saída ' + fmt(t.precoSaida) + '</b><span>pregões ' + t.entrada + ' → ' + t.saida + (t.aberta ? ' · posição aberta' : '') + '</span></div><b class="' + (t.retorno >= 0 ? 'an-fav' : 'an-des') + '">' + fmtPct(t.retorno) + '</b></div>';
    }).join('') : '<p class="an-note">Nenhum trade na regra no período buscado.</p>');
  }

  /* ---- perfil do investidor ---- */
  var QUIZ = [
    { q: 'Qual é o seu objetivo principal?', opts: [['Preservar o capital', 0], ['Crescer com calma', 1], ['Buscar o máximo de retorno', 2]] },
    { q: 'Por quanto tempo você pretende deixar o dinheiro investido?', opts: [['Menos de 1 ano', 0], ['1 a 5 anos', 1], ['Mais de 5 anos', 2]] },
    { q: 'Se sua carteira cair 10% em um mês, o que você faz?', opts: [['Vendo tudo para não perder mais', 0], ['Espero e reavalio com calma', 1], ['Aproveito para comprar mais', 2]] },
    { q: 'Qual é a sua experiência com ações e day trade?', opts: [['Nenhuma, estou começando', 0], ['Já investi algumas vezes', 1], ['Opero com frequência', 2]] }
  ];

  function renderQuiz() {
    var box = $('an-quiz');
    if (!box) return;
    box.innerHTML = QUIZ.map(function (item, qi) {
      return '<div class="an-pergunta"><b>' + (qi + 1) + '. ' + item.q + '</b>' +
        item.opts.map(function (o, oi) {
          return '<label><input type="radio" name="an-q' + qi + '" value="' + o[1] + '"' + (oi === 0 ? ' checked' : '') + '> ' + o[0] + '</label>';
        }).join('') + '</div>';
    }).join('');
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem('octo.analisador.perfil') || 'null'); } catch (e) {}
    if (saved) setHtml('an-perfil-res', '<p><b>Perfil salvo: ' + saved.perfil + '</b> — ' + saved.detalhe + '</p>');
  }

  function calcPerfil() {
    var total = 0;
    for (var qi = 0; qi < QUIZ.length; qi++) {
      var sel = document.querySelector('input[name="an-q' + qi + '"]:checked');
      if (sel) total += parseInt(sel.value, 10);
    }
    var perfil, detalhe;
    if (total <= 2) { perfil = 'Conservador'; detalhe = 'Exposição sugerida em ações: até 20% da carteira. Stop sugerido: 3%. Horizonte: curto a médio. Priorize preservar capital.'; }
    else if (total <= 5) { perfil = 'Moderado'; detalhe = 'Exposição sugerida em ações: até 50% da carteira. Stop sugerido: 5%. Horizonte: médio. Equilíbrio entre proteção e crescimento.'; }
    else { perfil = 'Arrojado'; detalhe = 'Exposição sugerida em ações: até 80% da carteira. Stop sugerido: 8%. Horizonte: longo. Aceita mais volatilidade e drawdown.'; }
    var out = { perfil: perfil, detalhe: detalhe, pontos: total, salvoEm: new Date().toISOString() };
    try { localStorage.setItem('octo.analisador.perfil', JSON.stringify(out)); } catch (e) {}
    setHtml('an-perfil-res', '<p><b>Seu perfil: ' + perfil + '</b> (' + total + '/8 pontos)</p><p>' + detalhe + '</p><p class="an-note">Sugestão educacional, salva só neste navegador. Não é recomendação de investimento.</p>');
    return out;
  }

  /* ---- IA Jetruge ---- */
  function iaSessionId() {
    if (state.iaSession) return state.iaSession;
    var id = 'octo-analisador-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    state.iaSession = id;
    return id;
  }

  function renderIaResumo() {
    var a = state.analysis, d = state.data;
    if (!a || !d) return;
    setText('an-ia-resumo', 'Ativo ' + d.symbol + ' · preço ' + fmt(d.price) + ' ' + (d.currency || '') +
      ' · RSI ' + (a.rsi === null ? '—' : fmt(a.rsi, 1)) +
      ' · SMA20 ' + (a.sma20 === null ? '—' : fmt(a.sma20)) +
      ' · SMA50 ' + (a.sma50 === null ? '—' : fmt(a.sma50)) +
      ' · MACD ' + (a.macd.line === null ? '—' : fmt(a.macd.line, 3)) +
      ' · Bollinger %B ' + (a.bollinger.pctB === null ? '—' : fmt(a.bollinger.pctB, 2)) +
      ' · volatilidade anual ' + fmtPct(a.volatilidadeAnual) +
      ' · Sharpe ' + (a.sharpe === null ? '—' : fmt(a.sharpe, 2)) +
      ' · score ' + a.score + '/100 · fonte: ' + sourceLabel(d.source) + '.');
  }

  async function askJertruge(question) {
    var box = $('an-ia-resposta');
    var input = $('an-ia-input');
    var q = (typeof question === 'string' ? question : (input ? input.value : '')).trim();
    if (!q) { if (box) box.textContent = 'Escreva uma pergunta ou use uma pergunta pronta.'; return; }
    if (!state.analysis) { if (box) box.textContent = 'Busque um ativo primeiro para a IA analisar os indicadores.'; return; }
    if (box) box.textContent = 'Jetruge analisando…';
    var resumo = ($('an-ia-resumo') && $('an-ia-resumo').textContent) || '';
    var message = 'Você é a Jetruge, assistente educacional do Analisador de Investimentos do OctoCookie. ' +
      'Responda em pt-BR, de forma didática, sem recomendação de compra ou venda. ' +
      'Pergunta do usuário: ' + q + '\n\nIndicadores calculados: ' + resumo;
    var sid = iaSessionId();
    try {
      var res = await fetch('/jertruge/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: message, provider: 'auto', mode: 'tecnico', session_id: sid, user_id: sid, history: [], save_files: false })
      });
      var data = await res.json();
      if (!res.ok || data.success === false) throw new Error((data && data.error) || ('Erro HTTP ' + res.status));
      var txt = data.resposta || data.response || data.text || data.message || '';
      if (!txt) throw new Error('A IA não retornou resposta.');
      if (box) box.textContent = txt;
      if (input) input.value = '';
    } catch (e) {
      if (box) box.textContent = 'A Jetruge está indisponível agora (' + (e.message || 'sem conexão') + '). Análise local a partir dos indicadores:\n\n' + localAnalysis(state.data.symbol, state.analysis, sourceLabel(state.data.source));
    }
  }

  /* ---- carregamento ---- */
  async function loadTicker(symbol) {
    symbol = String(symbol || '').trim().toUpperCase().replace(/[^A-Z0-9.]/g, '');
    if (!symbol) return;
    state.symbol = symbol;
    var inp = $('an-ticker'); if (inp) inp.value = symbol;
    setText('an-status', 'Buscando ' + symbol + '…');
    setText('an-fonte', 'Fonte: buscando…');
    try {
      var data = await fetchSeriesNoBench(symbol);
      var benchSymbol = isB3(symbol) ? BENCHMARK.B3 : BENCHMARK.EUA;
      var bench = null;
      if (benchSymbol !== symbol) {
        try { bench = await fetchSeriesNoBench(benchSymbol); } catch (e) { bench = null; }
      }
      state.data = data;
      state.bench = bench;
      state.analysis = computeAll(data.candles, bench ? bench.candles.map(function (c) { return c.c; }) : []);
      setText('an-status', symbol + ' carregado · ' + data.candles.length + ' pregões · ' + sourceLabel(data.source));
      renderOverview();
    } catch (e) {
      setText('an-status', 'Não foi possível carregar ' + symbol + ': ' + (e.message || e));
    }
  }

  function open() {
    if (!state.loaded) {
      state.loaded = true;
      renderQuiz();
      loadTicker(state.symbol);
    } else if (state.data) {
      renderOverview();
    }
  }

  function init() {
    applyRegion(detectRegion());
    var troca = $('an-trocar-regiao');
    if (troca) troca.addEventListener('click', function () {
      applyRegion(state.region === 'Brasil' ? 'EUA' : 'Brasil');
      if (state.loaded) loadTicker(state.symbol);
    });
    var btn = $('an-buscar');
    if (btn) btn.addEventListener('click', function () { loadTicker(($('an-ticker') || {}).value || 'AAPL'); });
    var inp = $('an-ticker');
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); loadTicker(inp.value); } });
    document.querySelectorAll('[data-an-ticker]').forEach(function (el) {
      el.addEventListener('click', function () { loadTicker(el.getAttribute('data-an-ticker')); });
    });
    var risco = $('an-risco-dia');
    if (risco) risco.addEventListener('change', renderDayTrade);
    var simBtn = $('an-simular');
    if (simBtn) simBtn.addEventListener('click', renderSimulator);
    var quizBtn = $('an-quiz-btn');
    if (quizBtn) quizBtn.addEventListener('click', calcPerfil);
    var iaBtn = $('an-ia-enviar');
    if (iaBtn) iaBtn.addEventListener('click', function () { askJertruge(); });
    var iaInp = $('an-ia-input');
    if (iaInp) iaInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); askJertruge(); } });
    document.querySelectorAll('[data-an-pergunta]').forEach(function (el) {
      el.addEventListener('click', function () { askJertruge(el.getAttribute('data-an-pergunta')); });
    });
    // Abre a aba pela primeira vez (observa a classe .active, como o site já faz).
    var page = $('inner-analisador');
    if (page && typeof MutationObserver !== 'undefined') {
      new MutationObserver(function () { if (page.classList.contains('active')) open(); })
        .observe(page, { attributes: true, attributeFilter: ['class'] });
      if (page.classList.contains('active')) open();
    }
    renderQuiz();
  }

  var api = {
    sma: sma, ema: ema, rsi: rsi, rsiSeries: rsiSeries, macd: macd,
    bollinger: bollinger, atr: atr, mean: mean, stddev: stddev,
    dailyReturns: dailyReturns, maxDrawdown: maxDrawdown, cagr: cagr,
    sharpe: sharpe, sortino: sortino, betaCorr: betaCorr,
    backtest: backtest, buyHold: buyHold, scoreFactors: scoreFactors,
    dayPlan: dayPlan, positionSize: positionSize,
    simulatedSeries: simulatedSeries, intradaySim: intradaySim,
    computeAll: computeAll, localAnalysis: localAnalysis,
    hashSeed: hashSeed, isB3: isB3, stooqSymbol: stooqSymbol,
    parseStooqCsv: parseStooqCsv, sourceLabel: sourceLabel,
    detectRegion: detectRegion, orderedSuggestions: orderedSuggestions, REGIONS: REGIONS, applyRegion: applyRegion,
    SUGGESTIONS: SUGGESTIONS,
    loadTicker: loadTicker, open: open, init: init
  };

  if (typeof window !== 'undefined') {
    window.__OCTO_ANALISADOR = api;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
  if (typeof globalThis !== 'undefined') globalThis.__OCTO_ANALISADOR = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
