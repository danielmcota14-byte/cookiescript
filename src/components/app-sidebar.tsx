import { useEffect, useState } from "react";
import type { Thread } from "@/lib/threads";

// Não existe mais menu lateral: toda a navegação vive no Cryptex
// (public/octocookie-app/cryptex.html). Este componente mantém a mesma
// assinatura para não quebrar as páginas que o importam.
//  - Dentro do Cryptex (iframe): não renderiza nada.
//  - Aberta sozinha: mostra só um botão para voltar ao OctoCookie.
const HOME = "/octocookie-app/cryptex.html";

type Props = {
  threads?: Thread[];
  onThreadsChange?: (t: Thread[]) => void;
};

export function AppSidebar(_props: Props) {
  const [standalone, setStandalone] = useState(false);
  useEffect(() => {
    try {
      setStandalone(window.self === window.top);
    } catch {
      setStandalone(false); // acesso bloqueado ao top = está dentro de um iframe
    }
  }, []);

  if (!standalone) return null;
  return (
    <a
      href={HOME}
      className="fixed left-3 top-3 z-30 rounded-full border bg-background/90 px-3 py-2 text-xs font-semibold shadow-sm backdrop-blur hover:bg-muted"
    >
      ← OctoCookie
    </a>
  );
}
