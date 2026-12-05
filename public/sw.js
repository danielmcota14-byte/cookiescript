// Service worker mínimo: exigido para instalar como app. Não faz cache de dados (carteira/bot precisam de rede).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
