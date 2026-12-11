#!/usr/bin/env bash
set -euo pipefail

echo "=== HTB Corse - Installation ==="

# Verifier les prerequis
command -v python3 >/dev/null 2>&1 || { echo "Erreur : Python 3 requis."; exit 1; }
command -v node    >/dev/null 2>&1 || { echo "Erreur : Node.js requis."; exit 1; }
command -v uv      >/dev/null 2>&1 || { echo "Installation de uv..."; pip install uv; }

# Backend
echo ""
echo "--- Backend ---"
cd backend
uv sync
uv run python scripts/init_db.py
uv run python scripts/import_data.py --demo
echo "Backend pret."
cd ..

# Frontend
echo ""
echo "--- Frontend ---"
cd frontend
npm install
if [ ! -f .env.local ]; then
  cp .env.example .env.local
  echo "Fichier .env.local cree depuis .env.example"
fi
echo "Frontend pret."
cd ..

# Config env
if [ ! -f config.env ]; then
  cp config.env.example config.env
  echo "Fichier config.env cree. Editez-le pour configurer le LLM."
fi

echo ""
echo "=== Installation terminee ==="
echo ""
echo "Pour demarrer :"
echo "  Terminal 1 : cd backend && uv run uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000"
echo "  Terminal 2 : cd frontend && npm run dev"
echo ""
echo "Pour activer un LLM local :"
echo "  1. Installer Ollama : https://ollama.com/"
echo "  2. ollama pull mistral       (ou mistral-nemo, qwen2.5:8b)"
echo "  3. Editer config.env et relancer le backend"
