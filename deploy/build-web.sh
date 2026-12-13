#!/usr/bin/env bash
# Gera o build web servido pelo deploy/Caddyfile, em $DAQUI_WEB_ROOT (padrão:
# deploy/dist). Um build só: os painéis de moderação (/admin) e de anúncios
# (/ads) são rotas do próprio app, em pedaços carregados sob demanda.
#
# Rode na máquina de build/CI, não num notebook com pouca RAM: o export do
# Expo (Metro) passa fácil de 8GB.
#
# Nenhuma URL é embutida: o app fala com a API da própria origem
# (BASE_URL/api/v1). Só o app nativo (EAS) precisa de EXPO_PUBLIC_API_URL.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${DAQUI_WEB_ROOT:-$ROOT/deploy/dist}"

(cd "$ROOT/frontend" && npx expo export --platform web --output-dir "$OUT")
