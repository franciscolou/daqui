#!/usr/bin/env node
// Gateway de desenvolvimento: junta tudo numa origem só, com as mesmas regras
// de caminho do deploy/Caddyfile de produção —
//
//   /api/*, /uploads/*  → backend FastAPI (8000)
//   todo o resto        → app Expo web (8081) — inclusive os painéis internos,
//                         que são rotas do app (/admin, /ads; ver lib/panelRoute.ts)
//
// Mudou uma regra aqui, mude no Caddyfile também (e vice-versa). Repassa
// WebSocket (o /api/v1/ws do app e o HMR do Metro) e mantém o Host
// original, pra os links que o backend monta com o host da requisição
// (uploads em dev, mídia assinada) saírem apontando pro gateway.
//
// Uso: node scripts/gateway.mjs  (PORT=8080 por padrão; o ./dev.sh já sobe)
import http from 'node:http';
import net from 'node:net';

const PORT = Number(process.env.PORT ?? 8080);
const BACKEND = Number(process.env.BACKEND_PORT ?? 8000);
const APP = Number(process.env.APP_PORT ?? 8081);

function target(path) {
  if (path.startsWith('/api/') || path.startsWith('/uploads/')) return BACKEND;
  return APP;
}

function forwardedHeaders(req) {
  return {
    ...req.headers,
    'x-forwarded-for': req.socket.remoteAddress ?? '',
    'x-forwarded-proto': 'http',
    'x-forwarded-host': req.headers.host ?? '',
  };
}

const server = http.createServer((req, res) => {
  const port = target((req.url ?? '/').split('?')[0]);
  const upstream = http.request(
    { host: '127.0.0.1', port, method: req.method, path: req.url, headers: forwardedHeaders(req) },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Gateway: nada respondendo na porta ${port} (${err.code ?? err.message}).\n`);
  });
  req.pipe(upstream);
});

server.on('upgrade', (req, socket, head) => {
  const port = target((req.url ?? '/').split('?')[0]);
  const upstream = net.connect(port, '127.0.0.1', () => {
    const headers = forwardedHeaders(req);
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (const [key, value] of Object.entries(headers)) {
      for (const v of Array.isArray(value) ? value : [value]) lines.push(`${key}: ${v}`);
    }
    upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const close = () => {
    socket.destroy();
    upstream.destroy();
  };
  upstream.on('error', close);
  socket.on('error', close);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Gateway em http://localhost:${PORT} (app /, API /api/v1, moderação /admin, anúncios /ads)`);
});
