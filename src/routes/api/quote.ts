import { createFileRoute } from "@tanstack/react-router";

// GET /api/quote?symbol=XXX — cotação histórica (Yahoo Finance, via servidor).
// Usado pela aba Analisador de Investimentos do Cryptex.
// Devolve { symbol, name, price, currency, closes: [{t,o,h,l,c,v}], source: 'yahoo' }.
// Conteúdo educacional — não é recomendação de investimento.

function toYahooSymbol(raw: string): string {
  const symbol = raw.trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, "");
  // Ticker da B3 (ex.: PETR4, VALE3, ITUB4, BOVA11) → sufixo .SA do Yahoo Finance
  if (/^[A-Z]{4}\d{1,2}$/.test(symbol)) return `${symbol}.SA`;
  return symbol;
}

async function fetchYahooQuote(symbol: string) {
  let json: any = null;
  let lastErr = "sem resposta";
  for (const host of ["query1", "query2"]) {
    try {
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=6mo&interval=1d`;
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        lastErr = `Yahoo ${res.status}`;
        continue;
      }
      json = await res.json();
      break;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : "erro de rede";
    }
  }
  if (!json) throw new Error(lastErr);
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error("Sem dados");
  const meta = result.meta;
  const quote = result.indicators?.quote?.[0] ?? {};
  const timestamps: number[] = result.timestamp ?? [];
  const closes: Array<{ t: number; o: number | null; h: number | null; l: number | null; c: number | null; v: number | null }> = [];
  for (let i = 0; i < timestamps.length; i++) {
    const c = quote.close?.[i];
    if (typeof c !== "number" || Number.isNaN(c)) continue;
    closes.push({
      t: timestamps[i] * 1000,
      o: quote.open?.[i] ?? null,
      h: quote.high?.[i] ?? null,
      l: quote.low?.[i] ?? null,
      c,
      v: quote.volume?.[i] ?? null,
    });
  }
  if (closes.length < 30) throw new Error("Poucos dados retornados");
  return {
    symbol: (meta.symbol || symbol).toUpperCase(),
    name: meta.shortName || meta.longName || meta.symbol || symbol.toUpperCase(),
    price: meta.regularMarketPrice ?? closes[closes.length - 1].c,
    currency: meta.currency || "USD",
    closes,
    source: "yahoo" as const,
  };
}

export const Route = createFileRoute("/api/quote")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const raw = (url.searchParams.get("symbol") || "").trim();
        if (!raw) {
          return Response.json({ error: "Informe o ticker: /api/quote?symbol=PETR4" }, { status: 400 });
        }
        const symbol = toYahooSymbol(raw);
        try {
          return Response.json(await fetchYahooQuote(symbol));
        } catch (e) {
          return Response.json(
            { error: e instanceof Error ? `Ação não encontrada ou API indisponível. (${e.message})` : "Erro ao buscar ação" },
            { status: 502 },
          );
        }
      },
    },
  },
});
