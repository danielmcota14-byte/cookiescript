import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  Bot, ChartNoAxesCombined, Wallet, Server,
  Users, ShieldCheck, ArrowUpRight, Globe, Mic, AudioLines, Sparkles,
  type LucideIcon,
} from "lucide-react";
import { AppSidebar } from "@/components/app-sidebar";
import { loadThreads, type Thread } from "@/lib/threads";
import { useAuth } from "@/lib/auth-context";
import { api } from "@/lib/token/api";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Cryptex — OctoCookie" },
      { name: "description", content: "Cryptex: central de acesso às ferramentas OctoCookie." },
    ],
  }),
  component: Home,
});

type Tool = { title: string; description: string; to: string; icon: LucideIcon; short: string; external?: boolean };
const TOOLS: Tool[] = [
  { title: "Assistente IA", description: "Peça ajuda para qualquer tarefa.", to: "/assistant", icon: Bot, short: "IA" },
  { title: "Trader", description: "Mercado e operações.", to: "/octo-app", icon: ChartNoAxesCombined, short: "Trader" },
  { title: "Carteira", description: "Seus ativos e saldos.", to: "/carteira", icon: Wallet, short: "Carteira" },
  { title: "Bot 24/7", description: "Automação e monitoramento.", to: "/bot-24x7", icon: Server, short: "Bot" },
  { title: "Comunidade", description: "Conecte-se com pessoas.", to: "/community", icon: Users, short: "Social" },
  { title: "Administração", description: "Controles do sistema.", to: "/adm.html", icon: ShieldCheck, short: "Admin", external: true },
];


type WalletSnapshot = {
  address: string;
  balance: string;
  symbol: string;
};

function FinancialOverview() {
  const { user, loading: authLoading } = useAuth();
  const [wallet, setWallet] = useState<WalletSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");

  const loadWallet = useCallback(async () => {
    if (!user) {
      setWallet(null);
      setError("Entre na sua conta OctoCookie para consultar sua carteira.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const [me, config] = await Promise.all([api.me(), api.config()]);
      if (!me.wallet) {
        setWallet(null);
        setError("Ainda não existe uma carteira vinculada a esta conta OctoCookie.");
        return;
      }
      if (me.balanceFormatted == null) {
        setWallet({ address: me.wallet.address, balance: "Indisponível", symbol: config.token?.symbol || "OCTO" });
        setError("A carteira está vinculada, mas o saldo não pôde ser consultado agora.");
        return;
      }
      setWallet({
        address: me.wallet.address,
        balance: me.balanceFormatted,
        symbol: config.token?.symbol || "OCTO",
      });
      setLastUpdated(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) {
      setWallet(null);
      setError(e instanceof Error ? e.message : "Não foi possível consultar a carteira OctoCookie.");
    } finally {
      setBusy(false);
    }
  }, [user]);

  useEffect(() => {
    if (!authLoading && user) void loadWallet();
    else if (!authLoading && !user) {
      setWallet(null);
      setError("Entre na sua conta OctoCookie para consultar sua carteira.");
    }
  }, [authLoading, user, loadWallet]);

  return (
    <section className="mb-4 overflow-hidden rounded-[22px] border border-[#f0e4dc] bg-white shadow-[0_5px_20px_rgba(0,0,0,.055)]" aria-label="Resumo financeiro OctoCookie">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f2eee9] px-4 py-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#999]">Painel financeiro OctoCookie</p>
          <h2 className="mt-1 text-[16px] font-extrabold tracking-tight">Sua carteira</h2>
        </div>
        <button type="button" onClick={() => void loadWallet()} disabled={busy || authLoading || !user}
          className="rounded-full bg-[#ff4f00] px-4 py-2 text-[11px] font-bold text-white transition hover:bg-[#e74700] disabled:opacity-60">
          {busy ? "Atualizando..." : "Atualizar saldo"}
        </button>
      </div>
      {wallet ? (
        <div className="p-4">
          <p className="text-[10px] text-[#888]">Saldo da sua carteira OctoCookie</p>
          <p className="mt-1 text-[27px] font-extrabold leading-none tracking-tight text-[#171717]">
            {wallet.balance} <span className="text-[15px] font-bold text-[#666]">{wallet.symbol}</span>
          </p>
          <div className="mt-4 rounded-xl bg-[#faf8f6] p-3">
            <p className="text-[9px] text-[#888]">Endereço da carteira vinculada à sua conta</p>
            <p className="mt-1 break-all text-[12px] font-bold">{wallet.address}</p>
          </div>
          <div className="mt-3 flex items-center justify-between gap-2">
            <p className="text-[9px] text-[#999]">Atualizado às {lastUpdated || "—"} · consulta pela conta OctoCookie</p>
            <a href="/carteira" className="text-[10px] font-bold text-[#ff4f00] hover:underline">Abrir carteira ↗</a>
          </div>
        </div>
      ) : (
        <div className="px-4 py-5">
          <p className="text-[13px] font-semibold text-[#333]">Seu saldo e endereço aparecem aqui.</p>
          <p className="mt-1 text-[11px] leading-relaxed text-[#888]">A consulta é feita pela sua conta OctoCookie, sem abrir a MetaMask nesta tela.</p>
          {error && <p role="status" className="mt-3 text-[11px] text-[#b54724]">{error}</p>}
        </div>
      )}
      {wallet && error && <p role="status" className="px-4 pb-3 text-[10px] text-[#b54724]">{error}</p>}
      <div className="border-t border-[#f2eee9] bg-[#fffaf7] px-4 py-2 text-[9px] leading-relaxed text-[#987c6d]">
        Dados da carteira vinculada à conta OctoCookie. O saldo é consultado no contrato do token configurado pelo projeto.
      </div>
    </section>
  );
}

function Home() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [active, setActive] = useState("Todos");
  useEffect(() => setThreads(loadThreads()), []);
  const filters = ["Todos", "IA", "Trader", "Carteira", "Bot", "Social", "Admin"];
  const visible = active === "Todos" ? TOOLS : TOOLS.filter((tool) => tool.short === active);

  return (
    <div className="flex h-full w-full bg-white text-[#111]">
      <AppSidebar threads={threads} onThreadsChange={setThreads} />
      <main className="min-w-0 flex-1 overflow-y-auto bg-white">
        <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-4 pb-6 pt-5 sm:px-6 md:px-9 md:pt-8">
          {/* Hero em mosaico, inspirado diretamente na referência visual */}
          <section className="cryptex-hero relative mb-3 h-[190px] overflow-hidden rounded-[28px] sm:h-[220px]" aria-label="Cryptex">
            <div className="cryptex-tile tile-a" /><div className="cryptex-tile tile-b" />
            <div className="cryptex-tile tile-c" /><div className="cryptex-tile tile-d" />
            <div className="cryptex-tile tile-e" /><div className="cryptex-tile tile-f" />
            <div className="cryptex-tile tile-g" /><div className="cryptex-orange" />
            <div className="absolute bottom-4 left-4 z-10 rounded-2xl bg-white px-4 py-3 shadow-[0_8px_24px_rgba(0,0,0,.12)] sm:bottom-5 sm:left-5">
              <p className="text-[10px] font-medium text-[#777]">Central de ferramentas</p>
              <h1 className="text-[27px] font-extrabold leading-none tracking-[-0.06em] sm:text-3xl">CR<span className="text-[#ff4f00]">Y</span>PTEX</h1>
            </div>
            <div className="absolute right-4 top-4 z-10 rounded-full bg-white/85 px-3 py-1.5 text-[10px] font-semibold tracking-[.16em] text-[#555] backdrop-blur">OCTOCOOKIE</div>
          </section>

          <FinancialOverview />

          {/* Dois cartões compactos como no mockup */}
          <section className="mb-3 grid grid-cols-[.78fr_1.55fr] gap-3" aria-label="Resumo">
            <div className="flex min-h-[104px] flex-col justify-between rounded-[20px] border border-[#ededed] bg-white p-3 shadow-[0_4px_14px_rgba(0,0,0,.055)]">
              <span className="text-[10px] text-[#666]">ferramentas</span>
              <strong className="text-[25px] font-bold leading-none tracking-tight text-[#ff4f00]">{TOOLS.length}</strong>
              <span className="text-[10px] text-[#777]">acessos disponíveis</span>
            </div>
            <div className="flex min-h-[104px] flex-col justify-between rounded-[20px] border border-[#ededed] bg-white p-3 shadow-[0_4px_14px_rgba(0,0,0,.055)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-[#666]">seu espaço</span>
                <Sparkles className="h-4 w-4 text-[#ff4f00]" />
              </div>
              <strong className="text-[23px] font-bold leading-none tracking-tight">Tudo em um só lugar</strong>
              <span className="text-[10px] text-[#777]">escolha uma ferramenta abaixo</span>
            </div>
          </section>

          {/* Pílulas de acesso no próprio Cryptex */}
          <section aria-label="Acessos rápidos" className="mb-4">
            <div className="cryptex-pills flex gap-2 overflow-x-auto pb-2">
              {filters.map((filter) => (
                <button key={filter} onClick={() => setActive(filter)} className={`shrink-0 rounded-full border px-4 py-2 text-[11px] font-semibold transition ${active === filter ? "border-[#111] bg-[#111] text-white" : "border-[#e8e8e8] bg-white text-[#222] hover:border-[#ff4f00] hover:text-[#ff4f00]"}`}>
                  {filter === "Todos" ? "A+ Abc" : filter}
                </button>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-2 gap-2.5 pb-24 sm:grid-cols-3 lg:grid-cols-4" aria-label="Ferramentas Cryptex">
            {visible.map((tool) => {
              const Icon = tool.icon;
              const content = (
                <>
                  <div className="mb-3 flex items-center justify-between">
                    <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#fff0e9] text-[#ff4f00]"><Icon className="h-[18px] w-[18px]" /></span>
                    <ArrowUpRight className="h-4 w-4 text-[#aaa] transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#ff4f00]" />
                  </div>
                  <h2 className="text-[13px] font-bold leading-tight">{tool.title}</h2>
                  <p className="mt-1 text-[10px] leading-relaxed text-[#777]">{tool.description}</p>
                </>
              );
              const cls = "group min-h-[108px] rounded-[19px] border border-[#ededed] bg-white p-3 shadow-[0_4px_14px_rgba(0,0,0,.045)] transition hover:-translate-y-0.5 hover:border-[#ffc4a9] hover:shadow-[0_8px_20px_rgba(0,0,0,.08)]";
              return tool.external ? <a key={tool.to} href={tool.to} className={cls}>{content}</a> : <Link key={tool.to} to={tool.to as never} className={cls}>{content}</Link>;
            })}
          </section>

          {/* Barra inferior de entrada/atalho para a IA */}
          <div className="sticky bottom-3 z-20 mt-auto">
            <Link to="/assistant" className="mx-auto flex max-w-2xl items-center gap-3 rounded-full border border-[#ededed] bg-white/95 px-3 py-2.5 shadow-[0_5px_22px_rgba(0,0,0,.10)] backdrop-blur hover:border-[#ffb18c]">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#fff0e9] text-[#ff4f00]"><Sparkles className="h-3.5 w-3.5" /></span>
              <span className="min-w-0 flex-1 text-[11px] text-[#999]">Digite aqui... converse com a Jertruge</span>
              <Globe className="h-4 w-4 text-[#555]" />
              <Mic className="h-4 w-4 text-[#555]" />
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#111] text-white"><AudioLines className="h-4 w-4" /></span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
