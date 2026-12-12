#!/usr/bin/env bash
set -e

echo "=== Preparando ambiente VPS para Aposentei! + Evolution API (Key: Ap0s3nt3i_Ev0_2026_950f45f91b64fc49092b50f5) ==="

if ! command -v docker >/dev/null 2>&1; then
  echo "Instalando Docker..."
  curl -fsSL https://get.docker.com | sh
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Instalando Docker Compose plugin..."
  sudo apt-get update && sudo apt-get install -y docker-compose-plugin
fi

if [ ! -f "../.env" ]; then
  cp "../.env.example" "../.env"
  echo "Arquivo .env criado a partir de .env.example"
fi

echo "Subindo containers..."
docker compose -f docker-compose.vps.yml up -d --build

echo "Pronto! Site em http://SEU_IP_VPS:3000 e Evolution API em http://SEU_IP_VPS:8080"
