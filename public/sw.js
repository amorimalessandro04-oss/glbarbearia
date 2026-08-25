// ---------------------------------------------------------------------------
// Service worker da GL Barbearia
//  - deixa o app abrir offline (cache dos arquivos da interface)
//  - recebe as notificacoes de "voce e o proximo"
// ---------------------------------------------------------------------------
const VERSAO = 'gl-v6';
const ESSENCIAIS = [
  '/',
  '/index.html',
  '/admin.html',
  '/css/estilo.css',
  '/js/comum.js',
  '/js/app.js',
  '/js/admin.js',
  '/manifest.webmanifest',
  '/img/icone-192.png',
  '/img/icone-512.png',
];

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(VERSAO)
      .then((cache) => cache.addAll(ESSENCIAIS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((chaves) => Promise.all(chaves.filter((c) => c !== VERSAO).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

// A API sempre vai na rede (dados de agenda nao podem ficar velhos).
// O resto tenta o cache primeiro para o app abrir rapido.
self.addEventListener('fetch', (evento) => {
  const url = new URL(evento.request.url);
  if (evento.request.method !== 'GET' || url.origin !== location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    evento.respondWith(fetch(evento.request).catch(() =>
      new Response(JSON.stringify({ erro: 'Sem internet agora.' }), {
        status: 503, headers: { 'Content-Type': 'application/json' },
      })));
    return;
  }

  // Abrir uma tela tenta a internet primeiro: assim, quando o app é atualizado,
  // ninguém fica preso numa versão velha guardada no celular. O cache entra
  // como salvação quando falta internet.
  if (evento.request.mode === 'navigate') {
    evento.respondWith(
      fetch(evento.request)
        .then((resposta) => {
          const copia = resposta.clone();
          caches.open(VERSAO).then((cache) => cache.put(evento.request, copia));
          return resposta;
        })
        .catch(() => caches.match(evento.request).then((r) => r || caches.match('/index.html'))),
    );
    return;
  }

  evento.respondWith(
    caches.match(evento.request).then((guardado) => {
      const daRede = fetch(evento.request)
        .then((resposta) => {
          if (resposta.ok) {
            const copia = resposta.clone();
            caches.open(VERSAO).then((cache) => cache.put(evento.request, copia));
          }
          return resposta;
        })
        .catch(() => guardado || caches.match('/index.html'));
      return guardado || daRede;
    }),
  );
});

// ------------------------------ notificacoes -------------------------------
self.addEventListener('push', (evento) => {
  let conteudo = { titulo: 'GL Barbearia', corpo: 'Você tem uma novidade no app.' };
  try { conteudo = { ...conteudo, ...evento.data.json() }; } catch { /* texto simples */ }

  evento.waitUntil(self.registration.showNotification(conteudo.titulo, {
    body: conteudo.corpo,
    icon: '/img/icone-192.png',
    badge: '/img/icone-192.png',
    tag: conteudo.tag || 'gl-barbearia',
    renotify: true,
    requireInteraction: conteudo.tag === 'sua-vez',
    vibrate: conteudo.vibrar ? [300, 120, 300, 120, 500] : [200, 100, 200],
    data: { url: conteudo.url || '/' },
    actions: [{ action: 'abrir', title: 'Abrir o app' }],
  }));
});

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  const destino = evento.notification.data?.url || '/';

  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((janelas) => {
      for (const janela of janelas) {
        if (janela.url.includes(location.origin)) {
          janela.focus();
          janela.postMessage({ tipo: 'notificacao-clicada', url: destino });
          return null;
        }
      }
      return self.clients.openWindow(destino);
    }),
  );
});
