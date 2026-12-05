import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { loadThreads, type Thread } from "@/lib/threads";
import { Activity, Bot, CheckCircle2, CircleAlert, LoaderCircle, Mic, MicOff, PhoneCall, RotateCcw, Send, ShieldCheck, Volume2, Wrench } from "lucide-react";

type Message = { role: "user" | "assistant"; content: string };
type SpeechRecognitionResultLike = { [index: number]: { transcript: string }; isFinal: boolean };
type SpeechRecognitionLike = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechRecognitionResultLike> }) => void) | null;
  onerror: (() => void) | null; onend: (() => void) | null; start: () => void; stop: () => void;
};
type SpeechWindow = Window & { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };

export const Route = createFileRoute("/tecnico-ia")({
  head: () => ({ meta: [{ title: "Técnico de IA — OctoCookie" }, { name: "description", content: "Atendimento inteligente e diagnóstico técnico do OctoCookie." }] }),
  component: TechnicianPage,
});

function TechnicianPage() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<{ name: string; status: "ok" | "fail" | "pending"; detail: string }[]>([]);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const sessionId = useRef(`octo-tech-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  useEffect(() => { setThreads(loadThreads()); }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, busy]);
  useEffect(() => () => { recognition.current?.stop(); window.speechSynthesis?.cancel(); }, []);

  async function diagnose() {
    setChecks([{ name: "Aplicação OctoCookie", status: "pending", detail: "Verificando resposta do servidor…" }, { name: "Serviço de bot", status: "pending", detail: "Consultando status…" }, { name: "Conexão com atendimento IA", status: "pending", detail: "Verificando endpoint…" }]);
    const results = await Promise.all([
      fetch("/", { method: "GET" }).then(r => ({ name: "Aplicação OctoCookie", status: r.ok ? "ok" as const : "fail" as const, detail: r.ok ? `Servidor respondeu (HTTP ${r.status})` : `Resposta HTTP ${r.status}` })).catch(() => ({ name: "Aplicação OctoCookie", status: "fail" as const, detail: "Não foi possível acessar a aplicação" })),
      fetch("/api/bot", { method: "GET" }).then(r => ({ name: "Serviço de bot", status: r.ok ? "ok" as const : "fail" as const, detail: r.ok ? "Endpoint respondeu" : `Resposta HTTP ${r.status}` })).catch(() => ({ name: "Serviço de bot", status: "fail" as const, detail: "Endpoint indisponível ou não configurado" })),
      fetch("/jertruge/api/chat", { method: "OPTIONS" }).then(r => ({ name: "Conexão com atendimento IA", status: r.status < 500 ? "ok" as const : "fail" as const, detail: r.status < 500 ? "Endpoint alcançável; autenticação/provedor será validado ao conversar" : `Resposta HTTP ${r.status}` })).catch(() => ({ name: "Conexão com atendimento IA", status: "fail" as const, detail: "Não foi possível alcançar o endpoint da Jertruge" })),
    ]);
    setChecks(results);
    const failed = results.filter(r => r.status === "fail");
    setMessages(prev => [...prev, { role: "assistant", content: failed.length ? `Diagnóstico concluído. Encontrei ${failed.length} verificação(ões) com falha: ${failed.map(f => f.name).join(", ")}. Veja os detalhes no painel de diagnóstico. Essas verificações não alteram arquivos nem dados.` : "Diagnóstico básico concluído: os endpoints verificados responderam. Isso não garante que todas as funções internas estejam perfeitas, mas não encontrei indisponibilidade nessas verificações." }]);
  }

  async function sendMessage(text = input) {
    const message = text.trim(); if (!message || busy) return;
    const next = [...messages, { role: "user" as const, content: message }];
    setMessages(next); setInput(""); setBusy(true); setError("");
    try {
      const response = await fetch("/jertruge/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message, provider: "auto", mode: "tecnico", session_id: sessionId.current, user_id: sessionId.current, history: messages.slice(-20), save_files: false }) });
      const data = await response.json();
      if (!response.ok || data.success === false) throw new Error(data.error || `Erro HTTP ${response.status}`);
      const answer = data.resposta || data.response || data.text || data.message || "O serviço de IA não retornou uma resposta.";
      setMessages([...next, { role: "assistant", content: answer }]);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível conectar ao serviço de IA."); }
    finally { setBusy(false); }
  }

  function speak(text: string) {
    if (!("speechSynthesis" in window)) { setError("Este navegador não oferece síntese de voz."); return; }
    window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(text); utterance.lang = "pt-BR"; utterance.rate = 1; utterance.onstart = () => setSpeaking(true); utterance.onend = () => setSpeaking(false); utterance.onerror = () => setSpeaking(false); window.speechSynthesis.speak(utterance);
  }

  function toggleVoice() {
    if (listening) { recognition.current?.stop(); setListening(false); return; }
    const Speech = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!Speech) { setError("Reconhecimento de voz não disponível neste navegador. Use Chrome ou Edge atualizado."); return; }
    const rec = new Speech(); recognition.current = rec; rec.lang = "pt-BR"; rec.continuous = false; rec.interimResults = false;
    rec.onresult = event => { const transcript = event.results[event.resultIndex]?.[0]?.transcript; if (transcript) void sendMessage(transcript); };
    rec.onerror = () => { setListening(false); setError("Não foi possível captar sua voz. Verifique a permissão do microfone."); };
    rec.onend = () => setListening(false);
    try { rec.start(); setListening(true); setError(""); } catch { setListening(false); setError("Não foi possível iniciar o microfone."); }
  }

  return <div className="flex h-full w-full bg-background"><AppSidebar threads={threads} onThreadsChange={setThreads}/><main className="flex min-w-0 flex-1 flex-col overflow-hidden">
    <header className="flex items-center justify-between border-b border-border bg-white/90 px-5 py-4 backdrop-blur md:px-8"><div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-2xl bg-orange-100 text-orange-600"><Wrench size={21}/></div><div><h1 className="text-lg font-semibold">Técnico de IA</h1><p className="text-xs text-muted-foreground">Atendimento inteligente · OctoCookie</p></div></div><button onClick={() => { setMessages([]); setError(""); }} className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-2 text-xs font-medium hover:bg-muted"><RotateCcw size={14}/> Nova conversa</button></header>
    <section className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-6 md:px-8"><div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5">
      <div className="grid gap-3 md:grid-cols-[1fr_auto]"><div className="rounded-2xl border bg-white p-4"><div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={17} className="text-emerald-600"/> Atendimento protegido</div><p className="mt-1 text-xs leading-5 text-muted-foreground">O técnico pode orientar e executar verificações básicas. Alterações em código, saldo, transações ou dados financeiros exigem revisão e autorização; nenhum reparo automático é aplicado por esta tela.</p></div><div className="flex flex-wrap items-center justify-center gap-2 rounded-2xl border bg-white p-3"><button onClick={toggleVoice} className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white ${listening ? "bg-red-600" : "bg-[#171717] hover:bg-orange-600"}`}>{listening ? <MicOff size={17}/> : <PhoneCall size={17}/>} {listening ? "Encerrar voz" : "Ligar ao Técnico de IA"}</button></div></div>
      <div className="rounded-2xl border bg-white p-4"><div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2 text-sm font-semibold"><Activity size={17}/> Diagnóstico do sistema</div><button onClick={() => void diagnose()} className="rounded-xl border px-3 py-2 text-xs font-semibold hover:bg-muted">Executar diagnóstico</button></div>{checks.length === 0 ? <p className="text-xs text-muted-foreground">Execute uma verificação para consultar a disponibilidade dos serviços.</p> : <div className="grid gap-2 sm:grid-cols-3">{checks.map(c => <div key={c.name} className="rounded-xl bg-muted/50 p-3"><div className="flex items-center gap-2 text-xs font-semibold">{c.status === "ok" ? <CheckCircle2 className="text-emerald-600" size={15}/> : c.status === "fail" ? <CircleAlert className="text-red-600" size={15}/> : <LoaderCircle className="animate-spin" size={15}/>} {c.name}</div><p className="mt-1 text-[11px] text-muted-foreground">{c.detail}</p></div>)}</div>}</div>
      <div className="flex-1 rounded-2xl border bg-white p-4 md:p-5">{messages.length === 0 ? <div className="flex min-h-56 flex-col items-center justify-center text-center"><div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-orange-100 text-orange-600"><Bot size={27}/></div><h2 className="text-xl font-semibold">Como posso ajudar?</h2><p className="mt-2 max-w-lg text-sm text-muted-foreground">Descreva o problema do OctoCookie ou ligue para conversar por voz. Posso orientar o diagnóstico e explicar os próximos passos.</p><div className="mt-5 flex flex-wrap justify-center gap-2">{["O Cryptex não está carregando", "Estou com problema no acesso", "Quero verificar um erro do site"].map(s => <button key={s} onClick={() => void sendMessage(s)} className="rounded-full border px-3 py-2 text-xs hover:border-orange-300 hover:bg-orange-50">{s}</button>)}</div></div> : <div className="space-y-5">{messages.map((m, i) => <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}><div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-6 ${m.role === "user" ? "bg-[#171717] text-white" : "border bg-muted/40 text-foreground"}`}><div>{m.content}</div>{m.role === "assistant" && <button onClick={() => speak(m.content)} className="mt-2 inline-flex items-center gap-1 text-xs text-orange-600 hover:underline"><Volume2 size={13}/> Ouvir resposta</button>}</div></div>)}</div>}{busy && <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle size={15} className="animate-spin"/> Técnico analisando sua solicitação…</div>}<div ref={bottom}/></div>
      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    </div></section>
    <form onSubmit={e => { e.preventDefault(); void sendMessage(); }} className="border-t border-border bg-white/95 px-4 py-4 md:px-8"><div className="mx-auto flex max-w-5xl items-end gap-2 rounded-2xl border bg-white p-2 shadow-sm focus-within:border-orange-300"><textarea value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendMessage(); } }} rows={1} placeholder="Descreva o problema que está acontecendo…" className="max-h-32 min-h-11 flex-1 resize-y border-0 bg-transparent px-3 py-3 text-sm outline-none"/><button type="button" onClick={toggleVoice} title="Falar" className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${listening ? "bg-red-600 text-white" : "bg-orange-100 text-orange-700 hover:bg-orange-200"}`}><Mic size={17}/></button><button disabled={busy || !input.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#171717] text-white hover:bg-orange-600 disabled:opacity-40" aria-label="Enviar mensagem"><Send size={17}/></button></div><p className="mx-auto mt-2 max-w-5xl text-center text-[11px] text-muted-foreground">Voz disponível conforme suporte e permissão do navegador. Não compartilhe senhas, chaves privadas ou códigos de autenticação.</p></form>
  </main></div>;
}
