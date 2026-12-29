#!/usr/bin/env node
/**
 * Zero-install local PostgreSQL for development.
 *
 *   npm run db:local        -> starts (and initialises on first run) a persistent
 *                              PostgreSQL cluster in ./.pgdata on port 5432.
 *                              Keep this terminal open while developing.
 *   npm run db:local:stop   -> force-stops a cluster left running in the background.
 *   npm run db:local:status -> prints whether the cluster is running.
 *
 * The connection string expected by the app (.env):
 *   postgresql://postgres:postgres@localhost:5432/mediflow?schema=public
 */
import EmbeddedPostgres from "embedded-postgres";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { spawnSync } from "node:child_process";

const DATA_DIR = path.resolve(process.cwd(), ".pgdata");
const PORT = Number(process.env.LOCAL_DB_PORT || 5432);
const DB_NAME = process.env.LOCAL_DB_NAME || "mediflow";
const command = process.argv[2] || "start";

function makeClient() {
  return new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    port: PORT,
    user: "postgres",
    password: "postgres",
    persistent: true,
    // Force UTF-8 so emoji / medical symbols (×10⁹, ৳, —) work even on Windows
    // machines whose default locale is a legacy codepage (e.g. WIN1252).
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    autoRehydrateSymlinks: true,
    onLog: (msg) => {
      if (process.env.DEBUG_PG) process.stdout.write(`[pg] ${msg}`);
    },
    onError: (err) => {
      if (process.env.DEBUG_PG) console.error("[pg]", err);
    },
  });
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port }, () => {
      socket.end();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
    socket.setTimeout(800, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function readPid() {
  try {
    const pidFile = path.join(DATA_DIR, "postmaster.pid");
    if (!fs.existsSync(pidFile)) return null;
    const pid = Number(fs.readFileSync(pidFile, "utf8").split(/\r?\n/)[0]);
    return Number.isFinite(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

async function start() {
  if (await isPortOpen(PORT)) {
    console.log(`Port ${PORT} is already in use. If PostgreSQL is already running there, just run "npm run setup".`);
    process.exit(1);
  }

  const pg = makeClient();
  const initialised = fs.existsSync(path.join(DATA_DIR, "PG_VERSION"));

  if (!initialised) {
    console.log("Initialising local PostgreSQL cluster in .pgdata (first run only)...");
    fs.mkdirSync(DATA_DIR, { recursive: true });
    await pg.initialise();
  }

  console.log("Starting local PostgreSQL...");
  await pg.start();

  try {
    await pg.createDatabase(DB_NAME);
    console.log(`Created database "${DB_NAME}".`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/already exists/i.test(message)) {
      // The database likely already exists but the driver surfaced a different wording.
      console.log(`Database "${DB_NAME}" check: ${message.split("\n")[0]}`);
    }
  }

  console.log("");
  console.log("  Local PostgreSQL is ready");
  console.log(`  postgresql://postgres:postgres@localhost:${PORT}/${DB_NAME}?schema=public`);
  console.log("");
  console.log("  Keep this terminal open. In another terminal run:");
  console.log("    npm run setup     (first time: apply migrations + seed demo data)");
  console.log("    npm run dev");
  console.log("");
  console.log("  Press Ctrl+C to stop the database.");

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    console.log("\nStopping local PostgreSQL...");
    try {
      await pg.stop();
    } catch {
      // ignore shutdown errors
    }
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  // Keep the event loop alive while the server runs.
  setInterval(() => {}, 1 << 30);
}

function pgCtlPath() {
  const platform = process.platform;
  const arch = process.arch;
  const pkg =
    platform === "win32"
      ? "@embedded-postgres/windows-x64"
      : platform === "darwin"
        ? `@embedded-postgres/darwin-${arch}`
        : `@embedded-postgres/linux-${arch}`;
  const candidate = path.join(process.cwd(), "node_modules", pkg, "native", "bin", platform === "win32" ? "pg_ctl.exe" : "pg_ctl");
  return fs.existsSync(candidate) ? candidate : null;
}

async function stop() {
  if (!fs.existsSync(path.join(DATA_DIR, "PG_VERSION"))) {
    console.log("No local PostgreSQL cluster found in .pgdata.");
    return;
  }
  // Preferred: graceful shutdown through pg_ctl (also stops child processes).
  const ctl = pgCtlPath();
  if (ctl) {
    const result = spawnSync(ctl, ["-D", DATA_DIR, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
    if (result.status === 0) {
      console.log("Stopped local PostgreSQL.");
      return;
    }
  }
  // Fallback: kill the postmaster tree recorded in postmaster.pid.
  const pid = readPid();
  if (!pid) {
    console.log("No running local PostgreSQL process was found.");
    return;
  }
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore" });
  } else {
    try {
      process.kill(pid, "SIGINT");
    } catch {
      // already gone
    }
  }
  await new Promise((r) => setTimeout(r, 1200));
  console.log(`Stopped local PostgreSQL (pid ${pid}).`);
}

async function status() {
  const pid = readPid();
  const open = await isPortOpen(PORT);
  console.log(
    open
      ? `Local PostgreSQL is running on port ${PORT}${pid ? ` (pid ${pid})` : ""}.`
      : "Local PostgreSQL is not running.",
  );
  console.log(`Data directory: ${DATA_DIR} (${fs.existsSync(path.join(DATA_DIR, "PG_VERSION")) ? "initialised" : "not initialised"})`);
}

async function reset() {
  await stop();
  if (fs.existsSync(DATA_DIR)) {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    console.log("Removed .pgdata. Run `npm run db:local` to create a fresh cluster.");
  }
}

switch (command) {
  case "start":
    await start();
    break;
  case "stop":
    await stop();
    break;
  case "status":
    await status();
    break;
  case "reset":
    await reset();
    break;
  default:
    console.error(`Unknown command "${command}". Use start | stop | status | reset.`);
    process.exit(1);
}
