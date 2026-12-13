// Painel só existe na web (app/admin/index.web.tsx) — no nativo, a rota não
// leva a lugar nenhum. O Expo Router exige esta versão sem plataforma.
export { default } from '../+not-found';
