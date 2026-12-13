// Config padrão do Expo + um desvio só de desenvolvimento: abrir o app web
// direto na porta do Metro (8081) manda pro gateway (8080, scripts/gateway.mjs),
// a origem única onde app, API e painéis respondem juntos — pela 8081 a API
// (/api/v1 na própria origem, lib/apiUrl.ts) nem existe.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const GATEWAY_PORT = process.env.GATEWAY_PORT ?? '8080';

const enhance = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) => {
  const next = enhance ? enhance(middleware, server) : middleware;
  return (req, res, nextFn) => {
    // Só navegação de página no navegador (o dev client nativo e os bundles
    // nunca mandam `sec-fetch-mode: navigate`) que não veio pelo gateway
    // (ele marca `x-forwarded-host`).
    if (req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && !req.headers['x-forwarded-host']) {
      const host = (req.headers.host ?? 'localhost').replace(/:\d+$/, '');
      res.writeHead(307, { Location: `http://${host}:${GATEWAY_PORT}${req.url ?? '/'}` });
      res.end();
      return;
    }
    return next(req, res, nextFn);
  };
};

module.exports = config;
