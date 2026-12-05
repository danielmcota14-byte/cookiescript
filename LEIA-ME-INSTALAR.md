# OctoCookie como app (sem APK)

O app instalado abre direto em https://cookiescript-jgvh.onrender.com/octocookie-app/cryptex.html, em tela cheia, sem barra de endereço.
É um PWA: nenhum APK é gerado nem baixado.

1. Faça o deploy no Render (tudo já está em `public/`: `manifest.webmanifest`, `sw.js`, `icons/`).
2. No Android (Chrome): abra o link acima, menu (três pontos) > **Instalar app** (ou o botão "Instalar app" do `index.html`).
   O Chrome cria o app na tela inicial.
3. No iPhone (Safari): Compartilhar > **Adicionar à Tela de Início**.

Observações: o plano gratuito do Render dorme após 15 min, então o primeiro acesso pode demorar.
Links para fora do site (ex.: MetaMask) abrem no navegador.
