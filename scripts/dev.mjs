#!/usr/bin/env node
/**
 * Liga o Cognita inteiro com um comando:  npm run dev   (ou dois cliques em iniciar.cmd)
 *
 *  1. Primeira vez? Cria o ambiente Python, instala dependências e o .env.
 *  2. Abre o Docker Desktop se estiver fechado e liga o banco (Postgres + pgvector).
 *  3. Aplica as migrations do banco.
 *  4. Sobe backend (porta 8000) e frontend (porta 3000) juntos, no mesmo terminal.
 *  5. Abre o navegador quando tudo estiver pronto.
 *
 * Ctrl+C desliga backend e frontend. O banco continua ligado (para desligar: npm run parar).
 * Opção: --sem-navegador  (não abre o navegador)
 */

import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BACKEND = join(ROOT, "backend");
const FRONTEND = join(ROOT, "frontend");
const isWin = process.platform === "win32";
const PY = join(BACKEND, ".venv", isWin ? "Scripts/python.exe" : "bin/python");
const API_URL = "http://localhost:8000/api/health";
const WEB_URL = "http://localhost:3000";
const openBrowser = !process.argv.includes("--sem-navegador");

const paint = (code) => (s) => `\x1b[${code}m${s}\x1b[0m`;
const c = {
  gray: paint(90),
  red: paint(31),
  green: paint(32),
  yellow: paint(33),
  blue: paint(34),
  cyan: paint(36),
  bold: paint(1),
};

const step = (msg) => console.log(`${c.cyan("●")} ${msg}`);
const ok = (msg) => console.log(`${c.green("✔")} ${msg}`);
const warn = (msg) => console.log(`${c.yellow("!")} ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(msg, hint) {
  console.error(`${c.red("✖")} ${msg}`);
  if (hint) console.error(c.gray(`  ${hint}`));
  shutdown(1);
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", shell: false, ...opts });
}

function lastLines(text, n = 6) {
  return (text || "").trim().split(/\r?\n/).slice(-n).join("\n  ");
}

async function isUp(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return r.status < 500;
  } catch {
    return false;
  }
}

async function waitFor(check, seconds) {
  for (let i = 0; i < seconds; i++) {
    if (await check()) return true;
    await sleep(1000);
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Encerramento                                                        */
/* ------------------------------------------------------------------ */

const children = [];
let stopping = false;

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  if (children.length) {
    console.log(c.gray("\nDesligando backend e frontend…"));
    console.log(c.gray("O banco continua ligado (rápido na próxima vez). Para desligar: npm run parar"));
  }
  for (const child of children) {
    if (child.exitCode !== null) continue;
    // No Windows, matar só o processo deixaria os "filhos" (ex.: o reload do uvicorn) vivos.
    if (isWin) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGINT");
  }
  setTimeout(() => process.exit(code), 300);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

/* ------------------------------------------------------------------ */
/* 1. Primeira vez: ambiente e dependências                            */
/* ------------------------------------------------------------------ */

function setup() {
  if (!existsSync(PY)) {
    step("Primeira vez: criando o ambiente Python (pode levar alguns minutos)…");
    const python = isWin ? "python" : "python3";
    let r = run(python, ["-m", "venv", ".venv"], { cwd: BACKEND });
    if (r.error || r.status !== 0)
      fail("Não consegui criar o ambiente Python.", "Instale o Python 3.12+ e tente de novo.");
    r = run(PY, ["-m", "pip", "install", "-q", "-e", ".[dev]"], { cwd: BACKEND, stdio: "inherit" });
    if (r.status !== 0) fail("Falha ao instalar as dependências do backend.");
    ok("Ambiente Python pronto");
  }

  const envFile = join(BACKEND, ".env");
  if (!existsSync(envFile)) {
    copyFileSync(join(BACKEND, ".env.example"), envFile);
    warn("Criei o backend/.env a partir do exemplo.");
    warn("Para usar o Gemini, coloque sua chave em GEMINI_API_KEY e use *_PROVIDER=gemini.");
  }

  if (!existsSync(join(FRONTEND, "node_modules"))) {
    step("Primeira vez: instalando dependências do frontend…");
    const r = run("npm", ["install"], { cwd: FRONTEND, stdio: "inherit", shell: isWin });
    if (r.status !== 0) fail("Falha ao instalar as dependências do frontend.");
    ok("Dependências do frontend instaladas");
  }
}

/* ------------------------------------------------------------------ */
/* 2. Docker e banco                                                   */
/* ------------------------------------------------------------------ */

function startDockerDesktop() {
  if (process.platform === "darwin") {
    spawn("open", ["-a", "Docker"], { detached: true, stdio: "ignore" }).unref();
    return true;
  }
  if (!isWin) return false;
  const candidates = [
    join(process.env.LOCALAPPDATA ?? "", "Programs", "DockerDesktop", "Docker Desktop.exe"),
    join(process.env.ProgramFiles ?? "C:\\Program Files", "Docker", "Docker", "Docker Desktop.exe"),
  ];
  const exe = candidates.find((p) => existsSync(p));
  if (!exe) return false;
  spawn(exe, [], { detached: true, stdio: "ignore" }).unref();
  return true;
}

async function startDatabase() {
  if (run("docker", ["--version"]).error)
    fail("Docker não encontrado.", "Instale o Docker Desktop: https://www.docker.com/products/docker-desktop/");

  if (run("docker", ["info"]).status !== 0) {
    step("Abrindo o Docker Desktop…");
    if (!startDockerDesktop()) fail("Docker não está rodando.", "Abra o Docker Desktop e tente de novo.");
    const ready = await waitFor(() => run("docker", ["info"]).status === 0, 150);
    if (!ready) fail("O Docker não ficou pronto a tempo.", "Abra o Docker Desktop, espere carregar e tente de novo.");
    ok("Docker pronto");
  }

  step("Ligando o banco de dados…");
  const r = run("docker", ["compose", "up", "-d"]);
  if (r.status !== 0) fail("Não consegui ligar o banco.", lastLines(r.stderr));
  const ready = await waitFor(
    () => run("docker", ["exec", "cognita-db", "pg_isready", "-U", "cognita"]).status === 0,
    60,
  );
  if (!ready) fail("O banco não respondeu a tempo.", "Veja os logs com: docker compose logs db");
  ok("Banco pronto (Postgres + pgvector)");
}

/* ------------------------------------------------------------------ */
/* 3. Migrations                                                       */
/* ------------------------------------------------------------------ */

function migrate() {
  step("Atualizando as tabelas do banco (migrations)…");
  const r = run(PY, ["-m", "alembic", "upgrade", "head"], { cwd: BACKEND });
  if (r.status !== 0) fail("Falha nas migrations.", lastLines(r.stderr));
  ok("Banco atualizado");
}

/* ------------------------------------------------------------------ */
/* 4. Backend + frontend                                               */
/* ------------------------------------------------------------------ */

function startService(name, color, cmd, args, cwd, shell = false) {
  const child = spawn(cmd, args, {
    cwd,
    shell,
    env: { ...process.env, FORCE_COLOR: "1", PYTHONIOENCODING: "utf-8" },
  });
  const prefix = color(`[${name}]`);
  for (const stream of [child.stdout, child.stderr]) {
    readline.createInterface({ input: stream }).on("line", (line) => console.log(`${prefix} ${line}`));
  }
  child.on("exit", (code) => {
    if (!stopping) fail(`O ${name} parou inesperadamente (código ${code}). Veja as mensagens acima.`);
  });
  children.push(child);
}

async function main() {
  console.log(c.bold("\n  Cognita AI — iniciando\n"));

  const [apiUp, webUp] = await Promise.all([isUp(API_URL), isUp(WEB_URL)]);
  if (apiUp && webUp) {
    ok(`O Cognita já está rodando em ${WEB_URL}`);
    if (openBrowser) openUrl(WEB_URL);
    return process.exit(0);
  }
  if (apiUp || webUp)
    fail(
      `A porta ${apiUp ? "8000" : "3000"} já está em uso por outro programa.`,
      "Feche a outra janela do Cognita (ou o programa que usa a porta) e tente de novo.",
    );

  setup();
  await startDatabase();
  migrate();

  step("Ligando backend e frontend…");
  startService("api", c.cyan, PY, ["-m", "uvicorn", "app.main:app", "--reload", "--port", "8000"], BACKEND);
  startService("web", c.blue, "npm", ["run", "dev"], FRONTEND, isWin);

  if (!(await waitFor(() => isUp(API_URL), 90))) fail("O backend não respondeu a tempo.");
  if (!(await waitFor(() => isUp(WEB_URL), 180))) fail("O frontend não respondeu a tempo.");

  console.log(
    `\n${c.green("  ✔ Cognita pronto!")}\n` +
      `    Interface:  ${c.bold(WEB_URL)}\n` +
      `    API:        http://localhost:8000/docs\n` +
      c.gray("    Ctrl+C para desligar\n"),
  );
  if (openBrowser) openUrl(WEB_URL);
}

function openUrl(url) {
  const [cmd, args] = isWin
    ? ["cmd", ["/c", "start", "", url]]
    : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
}

main().catch((err) => fail(`Erro inesperado: ${err.message}`));
