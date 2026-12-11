Write-Host "=== HTB Corse - Installation ===" -ForegroundColor Cyan

# Verifier les prerequis
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    Write-Host "Erreur : Python 3 requis." -ForegroundColor Red; exit 1
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Erreur : Node.js requis." -ForegroundColor Red; exit 1
}
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    Write-Host "Installation de uv..."
    pip install uv
}

# Backend
Write-Host "`n--- Backend ---" -ForegroundColor Yellow
Set-Location backend
uv sync
uv run python scripts/init_db.py
uv run python scripts/import_data.py --demo
Write-Host "Backend pret." -ForegroundColor Green
Set-Location ..

# Frontend
Write-Host "`n--- Frontend ---" -ForegroundColor Yellow
Set-Location frontend
npm install
if (-not (Test-Path .env.local)) {
    Copy-Item .env.example .env.local
    Write-Host "Fichier .env.local cree depuis .env.example"
}
Write-Host "Frontend pret." -ForegroundColor Green
Set-Location ..

# Config env
if (-not (Test-Path config.env)) {
    Copy-Item config.env.example config.env
    Write-Host "Fichier config.env cree. Editez-le pour configurer le LLM."
}

Write-Host "`n=== Installation terminee ===" -ForegroundColor Cyan
Write-Host ""
Write-Host "Pour demarrer :"
Write-Host "  Terminal 1 : cd backend; uv run uvicorn backend.app.main:app --reload --host 127.0.0.1 --port 8000"
Write-Host "  Terminal 2 : cd frontend; npm run dev"
Write-Host ""
Write-Host "Pour activer un LLM local :"
Write-Host "  1. Installer Ollama : https://ollama.com/"
Write-Host "  2. ollama pull mistral       (ou mistral-nemo, qwen2.5:8b)"
Write-Host "  3. Editer config.env et relancer le backend"
