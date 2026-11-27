# Cognita AI

> Conhecimento conectado. Inteligência aplicada.

Plataforma de processamento documental, RAG e experimentação com LLMs.

## Estrutura

```
cognita-ai/
├── backend/            # Python + FastAPI (pipeline RAG, provedores de IA)
├── frontend/           # Next.js + React + TypeScript + Tailwind
├── docs/               # Arquitetura, roadmap e diário de aprendizado
├── scripts/            # Scripts auxiliares
└── docker-compose.yml  # Postgres + pgvector local (alternativa ao Supabase)
```

## Pré-requisitos

- Python 3.12+
- Node.js 20+
- Docker (opcional, para banco local) **ou** um projeto no Supabase

## Rodando (jeito rápido)

**Dois cliques em `iniciar.cmd`** (Windows) ou, na pasta do projeto:

```bash
npm run dev
```

Um comando faz tudo: na primeira vez instala as dependências e cria o `backend/.env`;
abre o Docker Desktop se estiver fechado; liga o banco; aplica as migrations; sobe backend
e frontend juntos e abre http://localhost:3000.

- **Ctrl+C** (ou fechar a janela) desliga backend e frontend.
- O banco continua ligado para a próxima vez ser rápida. Para desligá-lo: `npm run parar`.
- Se o Cognita já estiver rodando, o comando só abre o navegador.

## Rodando passo a passo (manual)

### 1. Banco de dados (opcional, local)

```bash
docker compose up -d
```

### 2. Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows  (Linux/macOS: source .venv/bin/activate)
pip install -e ".[dev]"
copy .env.example .env          # preencha as chaves
alembic upgrade head            # cria/atualiza as tabelas
uvicorn app.main:app --reload
```

API em http://localhost:8000 — documentação interativa em http://localhost:8000/docs.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```

Interface em http://localhost:3000.

### Testes

```bash
cd backend && pytest
cd frontend && npm run lint && npm run build
```

> Não rode `npm run build` com o `npm run dev` ligado: os dois usam a pasta `.next`.
> Se a interface parar de responder, pare o dev, apague `frontend/.next` e suba de novo.

### Avaliação da busca

Com o arquivo `backend/evaluation/datasets/temas.md` enviado na Biblioteca:

```bash
cd backend && python -m scripts.eval_retrieval evaluation/datasets/temas.json --verbose
```

Mostra hit@1, hit@3, hit@5, MRR e latência média (ver `docs/aprendizado/04-busca-semantica.md`).

## Design

Identidade visual, tokens de cor, tipografia e componentes: [docs/design-system.md](docs/design-system.md).

## Roadmap

Veja [docs/roadmap.md](docs/roadmap.md). Status atual: **Etapa 5 — RAG funcional** concluída.
