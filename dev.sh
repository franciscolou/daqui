#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

cleanup() {
  echo ""
  echo "Encerrando..."
  # PIDs podem não existir ainda se o script falhou antes de subir tudo
  # (ex.: Docker indisponível) — com `set -u` isso quebrava o próprio cleanup.
  local pids=()
  for pid in "${BACKEND_PID:-}" "${FRONTEND_PID:-}" "${GATEWAY_PID:-}"; do
    [[ -n "$pid" ]] && pids+=("$pid")
  done
  if ((${#pids[@]})); then
    kill "${pids[@]}" 2>/dev/null || true
    wait "${pids[@]}" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

# Postgres local (ver docker-compose.yml na raiz) — mesmo banco usado em
# produção, só apontando pro container local via DATABASE_URL no .env.
echo "▶ Postgres   → localhost:5432 (docker compose)"
docker compose -f "$ROOT/docker-compose.yml" up -d db
until docker compose -f "$ROOT/docker-compose.yml" exec -T db pg_isready -U daqui >/dev/null 2>&1; do
  sleep 1
done

# Inclui o domínio de anúncios (planos, campanhas, pagamento — rotas /ads/*
# e /ads-admin/*). Seed inicial: cd backend && .venv/bin/python -m app.seed_ads_admin
# && .venv/bin/python -m app.seed_ads_plans
echo "▶ Backend    → http://localhost:8080/api/v1  (uvicorn na 8000)"
cd "$ROOT/backend"
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --reload --host 0.0.0.0 --port 8000 &
BACKEND_PID=$!

echo "▶ App        → http://localhost:8080/  (Expo na 8081)"
cd "$ROOT/frontend"
# EXPO_PUBLIC_API_URL / EXPO_PUBLIC_ADS_API_URL não são setados aqui de propósito —
# na web, lib/apiUrl.ts usa a própria origem (o gateway abaixo); no nativo,
# localhost:8000 (ou o .env.local do scripts/use-emulator-env.sh).
npx expo start --web &
FRONTEND_PID=$!

# Painéis internos — moderação (/admin, login moderador@daqui.com / senha123,
# conta garantida por `python -m app.seed_moderator`) e anúncios (/ads, login
# ads@daqui.com / senha123, `python -m app.seed_ads_admin`) — são rotas do
# próprio app acima (frontend/app/admin, frontend/app/ads), sem processo próprio.

# Origem única, igual à de produção (BASE_URL no backend/.env): mesmas regras
# de caminho do deploy/Caddyfile. Abra tudo por aqui, não pelas portas acima.
echo "▶ Gateway    → http://localhost:8080  (moderação em /admin, anúncios em /ads)"
node "$ROOT/scripts/gateway.mjs" &
GATEWAY_PID=$!

wait "$BACKEND_PID" "$FRONTEND_PID" "$GATEWAY_PID"
