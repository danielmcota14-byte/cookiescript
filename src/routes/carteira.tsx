import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/carteira")({
  head: () => ({
    meta: [
      { title: "Cryptex — OctoCookie" },
      {
        name: "description",
        content: "Cryptex: carteira e ferramentas do ecossistema OctoCookie.",
      },
    ],
  }),
  component: Carteira,
});

function Carteira() {
  return (
    <main className="h-full min-h-0 w-full overflow-hidden bg-background">
      <iframe
        src="/octocookie-app/cryptex.html"
        title="Cryptex"
        className="h-full min-h-0 w-full border-0 bg-background"
        allow="clipboard-read; clipboard-write"
      />
    </main>
  );
}
