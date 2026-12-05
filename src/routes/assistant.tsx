import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect } from "react";

// Tudo do OctoCookie agora vive dentro do Cryptex (public/octocookie-app/cryptex.html).
// Esta rota só redireciona para a aba certa; não existe mais menu lateral.
const DEST = "/octocookie-app/cryptex.html#assist";

export const Route = createFileRoute("/assistant")({
  head: () => ({ meta: [{ title: "OctoCookie" }] }),
  beforeLoad: () => {
    if (typeof window === "undefined") throw redirect({ href: DEST });
  },
  component: Go,
});

function Go() {
  useEffect(() => {
    window.location.replace(DEST);
  }, []);
  return (
    <p className="p-6 text-sm">
      Abrindo o OctoCookie… <a href={DEST} className="underline">clique aqui</a> se não abrir.
    </p>
  );
}
