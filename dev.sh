#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

# --mobile-test: Android físico pelo cabo USB (development build já instalado).
# Troca o frontend/.env.local por um que aponta a API pro localhost (sobrepõe o
# do emulador, 10.0.2.2) e liga o `adb reverse` das portas 8081 (Metro, via
# gateway) e 8000 (API) — o localhost do celular passa a ser o do PC. Tudo é desfeito ao sair,
# por qualquer motivo; se o script morrer sem conseguir (SIGKILL, terminal
# fechado à força), a próxima execução do ./dev.sh desfaz antes de começar.
MOBILE_TEST=0
for arg in "$@"; do
  case "$arg" in
    --mobile-test) MOBILE_TEST=1 ;;
    *) echo "Uso: ./dev.sh [--mobile-test]" >&2; exit 1 ;;
  esac
done

ENV_LOCAL="$ROOT/frontend/.env.local"
ENV_BACKUP="$ROOT/frontend/.env.local.mobile-test-backup"
ENV_LOCK="$ROOT/frontend/.env.local.mobile-test-lock"

ADB=""
if command -v adb >/dev/null 2>&1; then
  ADB="adb"
else
  # adb do Windows (Android Studio) — chamável direto do WSL.
  for candidate in /mnt/c/Users/*/AppData/Local/Android/Sdk/platform-tools/adb.exe; do
    [[ -x "$candidate" ]] && ADB="$candidate" && break
  done
fi

restore_mobile_env() {
  [[ -f "$ENV_LOCK" ]] || return 0
  if [[ -f "$ENV_BACKUP" ]]; then
    mv -f "$ENV_BACKUP" "$ENV_LOCAL"
  else
    rm -f "$ENV_LOCAL"
  fi
  rm -f "$ENV_LOCK"
  if [[ -n "$ADB" ]]; then
    "$ADB" reverse --remove tcp:8081 >/dev/null 2>&1 || true
    "$ADB" reverse --remove tcp:8000 >/dev/null 2>&1 || true
  fi
  echo "▶ Modo celular desfeito: frontend/.env.local restaurado."
}

# Sobra de uma execução --mobile-test que morreu sem limpar.
restore_mobile_env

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
  restore_mobile_env
}
trap cleanup EXIT INT TERM HUP

if ((MOBILE_TEST)); then
  if [[ -z "$ADB" ]]; then
    echo "adb não encontrado (nem no PATH nem no Android SDK do Windows)." >&2
    exit 1
  fi
  if ! "$ADB" devices | tr -d '\r' | grep -q $'\tdevice$'; then
    echo "Nenhum Android conectado. Ligue o cabo e aceite a depuração USB no celular." >&2
    exit 1
  fi
  # A lock vem antes de mexer em qualquer coisa: é ela que diz ao restore que
  # há algo pra desfazer.
  touch "$ENV_LOCK"
  [[ -f "$ENV_LOCAL" ]] && cp "$ENV_LOCAL" "$ENV_BACKUP"
  cat > "$ENV_LOCAL" <<'ENV'
# Gerado por ./dev.sh --mobile-test — restaurado automaticamente ao sair.
EXPO_PUBLIC_API_URL=http://localhost:8000/api/v1
EXPO_PUBLIC_ADS_API_URL=http://localhost:8000/api/v1
ENV
  # A 8081 do celular vai pro gateway (8080), não direto pro Metro: o adb do
  # Windows conecta em 127.0.0.1, e o WSL só repassa o Metro (que escuta em
  # IPv6, `*:8081`) pelo ::1 — direto dava "unexpected end of stream". O
  # gateway escuta em 0.0.0.0 e repassa tudo que não é /api pro Metro.
  "$ADB" reverse tcp:8081 tcp:8080 >/dev/null
  "$ADB" reverse tcp:8000 tcp:8000 >/dev/null
  # O Metro anuncia localhost:8081 (via adb reverse) em vez do IP interno do WSL.
  export REACT_NATIVE_PACKAGER_HOSTNAME=localhost
  echo "▶ Celular    → adb reverse 8081/8000 ligado, .env.local apontando pro localhost"
  if ! "$ADB" shell pm list packages com.daqui.app | grep -q com.daqui.app; then
    echo "  ⚠ O app Daqui (development build) não está instalado no celular." >&2
    echo "    Gere com: cd frontend && npx eas-cli build --profile development --platform android" >&2
  fi
fi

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

if ((MOBILE_TEST)); then
  # Abre o app no celular já apontando pro Metro, assim que ele responder.
  (
    until curl -fs http://localhost:8081/status 2>/dev/null | grep -q running; do sleep 1; done
    "$ADB" shell am start -a android.intent.action.VIEW \
      -d "exp+daqui://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081" >/dev/null 2>&1 || true
  ) &
fi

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
