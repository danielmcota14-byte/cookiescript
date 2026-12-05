import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { loadThreads, type Thread } from "@/lib/threads";
import { Bot, Send, Sparkles, User, LoaderCircle, RotateCcw } from "lucide-react";

type Message = { role: "user" | "assistant"; content: string };
const STORAGE_KEY = "octo-jertruge-chat-v1";

export const Route = createFileRoute("/assistant")({
  head: () => ({ meta: [{ title: "Jertruge IA — OctoCookie" }, { name: "description", content: "Assistente de IA integrada ao ecossistema OctoCookie." }] }),
  component: AssistantPage,
});

function AssistantPage() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sessionId] = useState(() => `octo-${Math.random().toString(36).slice(2)}-${Date.now()}`);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { setThreads(loadThreads()); try { const saved = localStorage.getItem(STORAGE_KEY); if (saved) setMessages(JSON.parse(saved)); } catch {} }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);
  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-80))); } catch {} }, [messages]);

  async function sendMessage(text = input) {
    const message = text.trim();
    if (!message || busy) return;
    const next = [...messages, { role: "user" as const, content: message }];
    setMessages(next); setInput(""); setBusy(true); setError("");
    try {
      const response = await fetch("/jertruge/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, provider: "auto", session_id: sessionId, user_id: sessionId, history: messages.slice(-30), save_files: false }),
      });
      const data = await response.json();
      if (!response.ok || data.success === false) throw new Error(data.error || `Erro HTTP ${response.status}`);
      const answer = data.resposta || data.response || data.text || data.message || "A Jertruge não retornou uma resposta.";
      setMessages([...next, { role: "assistant", content: answer }]);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível conectar à Jertruge."); }
    finally { setBusy(false); }
  }

  return <div className="flex h-full w-full bg-background">
    <AppSidebar threads={threads} onThreadsChange={setThreads} />
    <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-border bg-white/90 px-5 py-4 backdrop-blur md:px-8">
        <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-2xl bg-[#fff0e9] text-[#ff5b1a]"><Bot size={21}/></div><div><h1 className="text-lg font-semibold">Jertruge</h1><p className="text-xs text-muted-foreground">Assistente inteligente · OctoCookie</p></div></div>
        <button onClick={() => setMessages([])} className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-2 text-xs font-medium hover:bg-muted"><RotateCcw size={14}/> Nova conversa</button>
      </header>
      <section className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-7 md:px-8">
        <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col">
          {messages.length === 0 ? <div className="m-auto w-full max-w-2xl py-12 text-center">
            <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-[24px] bg-[#ff5b1a] text-white shadow-lg shadow-orange-200"><Sparkles size={29}/></div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[.2em] text-[#ff5b1a]">Sua inteligência de apoio</p>
            <h2 className="mb-3 text-3xl font-semibold tracking-tight md:text-4xl">O que vamos resolver hoje?</h2>
            <p className="mx-auto mb-8 max-w-lg text-sm leading-6 text-muted-foreground">Pergunte, planeje, estude, escreva, programe ou analise ideias e arquivos. A Jertruge está conectada ao motor de IA do projeto.</p>
            <div className="grid gap-3 text-left sm:grid-cols-2">
              {["Explique um assunto de forma simples", "Ajude a criar um projeto", "Analise uma ideia de negócio", "Escreva ou revise um código"].map((item) => <button key={item} onClick={() => sendMessage(item)} className="rounded-2xl border border-border bg-white p-4 text-sm shadow-sm transition hover:-translate-y-0.5 hover:border-[#ffb08e] hover:shadow-md">{item}<span className="ml-2 text-[#ff5b1a]">↗</span></button>)}
            </div>
          </div> : <div className="space-y-6">{messages.map((m, i) => <div key={i} className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            {m.role === "assistant" && <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#fff0e9] text-[#ff5b1a]"><Bot size={18}/></div>}
            <div className={`max-w-[85%] whitespace-pre-wrap rounded-3xl px-4 py-3 text-sm leading-6 shadow-sm md:max-w-[78%] ${m.role === "user" ? "rounded-br-md bg-[#171717] text-white" : "rounded-bl-md border border-border bg-white text-foreground"}`}>{m.content}</div>
            {m.role === "user" && <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#171717] text-white"><User size={17}/></div>}
          </div>)}</div>}
          {busy && <div className="mt-5 flex items-center gap-3 text-sm text-muted-foreground"><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#fff0e9] text-[#ff5b1a]"><LoaderCircle className="animate-spin" size={18}/></div>A Jertruge está pensando…</div>}
          {error && <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}<p className="mt-1 text-xs">Verifique se o servidor Python da Jertruge iniciou e se as credenciais do provedor estão configuradas.</p></div>}
          <div ref={bottom}/>
        </div>
      </section>
      <form onSubmit={(e) => { e.preventDefault(); void sendMessage(); }} className="border-t border-border bg-white/95 px-4 py-4 md:px-8">
        <div className="mx-auto flex max-w-4xl items-end gap-2 rounded-[24px] border border-border bg-white p-2 shadow-[0_8px_28px_-18px_rgba(0,0,0,.35)] focus-within:border-[#ff9a70] focus-within:ring-4 focus-within:ring-orange-100">
          <textarea value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }} rows={1} placeholder="Digite sua mensagem para a Jertruge…" className="max-h-36 min-h-11 flex-1 resize-y border-0 bg-transparent px-3 py-3 text-sm outline-none ring-0 placeholder:text-muted-foreground focus:outline-none focus:ring-0" />
          <button disabled={busy || !input.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#171717] text-white transition hover:bg-[#ff5b1a] disabled:cursor-not-allowed disabled:opacity-40" aria-label="Enviar mensagem"><Send size={17}/></button>
        </div>
        <p className="mx-auto mt-2 max-w-4xl text-center text-[11px] text-muted-foreground">A Jertruge pode cometer erros. Confira informações importantes antes de agir.</p>
      </form>
    </main>
  </div>;
}
