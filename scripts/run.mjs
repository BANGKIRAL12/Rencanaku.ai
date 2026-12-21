import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import semver from "semver";
import { runMigrations } from "./migrate.mjs";

const require = createRequire(import.meta.url);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 3000;

function readPackageJson() {
  const pkgPath = path.join(PROJECT_ROOT, "package.json");
  return JSON.parse(fs.readFileSync(pkgPath, "utf8"));
}

export function checkNodeVersion(currentVersion, requiredRange) {
  const normalized = semver.coerce(currentVersion);
  if (!normalized || !semver.satisfies(normalized, requiredRange)) {
    return {
      ok: false,
      message: `Membutuhkan Node.js ${requiredRange}, ditemukan v${currentVersion}.`,
    };
  }
  return { ok: true };
}

export function parsePort(rawPort) {
  if (rawPort === undefined || rawPort === "") {
    return DEFAULT_PORT;
  }
  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`APP_PORT tidak valid: ${rawPort}`);
  }
  return parsed;
}

export function ensureSecretFile(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });

  if (process.env.APP_SECRET && process.env.APP_SECRET.trim().length > 0) {
    return { created: false, source: "env" };
  }

  const secretPath = path.join(dataDir, ".secret");
  if (fs.existsSync(secretPath)) {
    return { created: false, secretPath, source: "file" };
  }

  const secretValue = crypto.randomBytes(32).toString("base64url");
  const tempPath = `${secretPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    fs.writeFileSync(tempPath, `${secretValue}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tempPath, secretPath);
    try {
      fs.chmodSync(secretPath, 0o600);
    } catch {
      // Di beberapa filesystem Windows mode POSIX tidak didukung.
    }
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // Abaikan kegagalan pembersihan berkas sementara.
    }
    throw error;
  }

  return { created: true, secretPath, source: "file" };
}

export function isPortAvailable(host, port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();

    server.once("error", (error) => {
      if (error && error.code === "EADDRINUSE") {
        resolve(false);
        return;
      }
      reject(error);
    });

    server.listen({ host, port }, () => {
      server.close(() => resolve(true));
    });
  });
}

function resolveNextBin() {
  return require.resolve("next/dist/bin/next", { paths: [PROJECT_ROOT] });
}

function buildAppIfNeeded(rebuild, env) {
  const buildIdPath = path.join(PROJECT_ROOT, ".next", "BUILD_ID");
  if (!rebuild && fs.existsSync(buildIdPath)) {
    return;
  }

  process.stdout.write("Membangun aplikasi Next.js...\n");
  const nextBin = resolveNextBin();
  const result = spawnSync(process.execPath, [nextBin, "build"], {
    cwd: PROJECT_ROOT,
    env,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function printStartupBanner(host, port) {
  const displayHost = host === "0.0.0.0" ? "127.0.0.1" : host;
  process.stdout.write(`\nRencanaku.ai berjalan di http://${displayHost}:${port}\n`);
  process.stdout.write("Akses jarak jauh privat (opsional, Tailscale Serve):\n");
  process.stdout.write(`  tailscale serve --bg ${port}\n`);
  process.stdout.write(
    "Catatan: jangan gunakan Tailscale Funnel (membuka aplikasi ke internet publik).\n\n"
  );
}

async function main() {
  const pkg = readPackageJson();
  const requiredNode = pkg.engines?.node ?? ">=22.0.0 <25";
  const nodeCheck = checkNodeVersion(process.versions.node, requiredNode);

  if (!nodeCheck.ok) {
    process.stderr.write(`${nodeCheck.message}\n`);
    process.exit(1);
  }

  process.env.NEXT_TELEMETRY_DISABLED = "1";

  const rebuild = process.argv.includes("--rebuild");
  const host = process.env.APP_HOST?.trim() || DEFAULT_HOST;
  const port = parsePort(process.env.APP_PORT?.trim());
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(PROJECT_ROOT, "data"));

  const childEnv = {
    ...process.env,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    DATA_DIR: dataDir,
    APP_HOST: host,
    APP_PORT: String(port),
  };

  ensureSecretFile(dataDir);

  const available = await isPortAvailable(host, port);
  if (!available) {
    process.stderr.write(`Port ${port} dipakai, gunakan APP_PORT=xxxx\n`);
    process.exit(1);
  }

  const migrationResult = runMigrations({ dataDir });
  process.stdout.write(
    `Database siap (${migrationResult.dbPath}, user_version=${migrationResult.userVersion})\n`
  );

  buildAppIfNeeded(rebuild, childEnv);
  printStartupBanner(host, port);

  const nextBin = resolveNextBin();
  const serverProcess = spawn(
    process.execPath,
    [nextBin, "start", "-H", host, "-p", String(port)],
    {
      cwd: PROJECT_ROOT,
      env: childEnv,
      stdio: "inherit",
    }
  );

  const forwardSignal = (signal) => {
    if (!serverProcess.killed) {
      serverProcess.kill(signal);
    }
  };

  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  serverProcess.on("error", (error) => {
    process.stderr.write(`Gagal menjalankan server: ${error.message}\n`);
    process.exit(1);
  });

  serverProcess.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 0);
  });
}

const isMainModule =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Gagal menjalankan Rencanaku.ai: ${message}\n`);
    process.exit(1);
  });
}
