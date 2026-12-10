/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * @file dev-launcher.js
 * @description Safe Next.js 16 dev server orchestrator for Windows/POSIX workspaces.
 *              1. Validates port flags (`--port`, `-p`, `PORT`) and custom `NEXT_DIST_DIR` paths against
 *                 path-traversal and drive-letter escapes before any filesystem access.
 *              2. Preserves Playwright E2E CLI flags (`--hostname`, `--port`) and `.next-e2e` isolation.
 *              3. Refuses startup if `devPort` already has an active listener (preventing cache corruption).
 *              4. Clears stale `.next/dev` artifacts (or `${distDir}/dev` when isolated) before launching
 *                 `next dev --webpack` so multi-day manifests and Windows Turbopack Watchpack cutoffs never occur.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const {
  cleanDevCache,
  probeListeningPidsOnPort,
} = require("./clean-dev-cache");

const ROOT_DIR = path.resolve(__dirname, "..");
const LOW_FREE_MEMORY_BYTES = 1024 * 1024 * 1024;

/** Resolve the branch without requiring Git to be installed or a worktree to be attached. */
function resolveGitRevision(rootDir, runGit = execFileSync) {
  const run = (args) => String(runGit("git", ["-C", rootDir, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 1500,
    windowsHide: true,
  })).trim();

  try {
    const branch = run(["symbolic-ref", "--quiet", "--short", "HEAD"]);
    if (branch) return branch.replace(/[\r\n\x00-\x1f\x7f]/g, "?");
  } catch {
    // A detached HEAD and an unavailable Git binary both need a safe fallback.
  }
  try {
    const revision = run(["rev-parse", "--short", "HEAD"]);
    return /^[0-9a-f]{4,64}$/i.test(revision) ? `detached ${revision}` : "unavailable";
  } catch {
    return "unavailable";
  }
}

/** Report physical memory as a diagnostic only; a low value does not establish a 404 cause. */
function buildStartupDiagnostics({ rootDir, port, distRel, revision, freeBytes, totalBytes }) {
  const gib = (bytes) => (bytes / (1024 ** 3)).toFixed(1);
  const memoryValid = Number.isFinite(freeBytes) && freeBytes >= 0 &&
    Number.isFinite(totalBytes) && totalBytes > 0 && freeBytes <= totalBytes;
  return {
    lines: [
      `[Dev Launcher] Workspace: ${rootDir}`,
      `[Dev Launcher] Revision: ${revision}`,
      `[Dev Launcher] Port: ${port}; build directory: ${distRel}`,
      memoryValid
        ? `[Dev Launcher] Available physical memory: ${gib(freeBytes)} GiB of ${gib(totalBytes)} GiB`
        : "[Dev Launcher] Available physical memory: unavailable",
    ],
    lowMemory: memoryValid && freeBytes < LOW_FREE_MEMORY_BYTES,
  };
}

/**
 * Validates and normalizes `NEXT_DIST_DIR` before touching any lock or cache path.
 * Mirrors `resolveDistDir()` in `next.config.ts` so traversal or root targets fail closed.
 * @param {string} rootDir
 * @param {string | undefined} rawCandidate
 * @returns {{ distRel: string, devDir: string, isDefault: boolean }}
 */
function resolveValidatedDistDir(rootDir = ROOT_DIR, rawCandidate = process.env.NEXT_DIST_DIR) {
  const candidate = rawCandidate ? rawCandidate.trim() : "";
  if (!candidate) {
    return {
      distRel: ".next",
      devDir: path.join(rootDir, ".next", "dev"),
      isDefault: true,
    };
  }

  if (
    path.isAbsolute(candidate) ||
    path.win32.isAbsolute(candidate) ||
    /^[A-Za-z]:/.test(candidate)
  ) {
    throw new Error(
      `Invalid NEXT_DIST_DIR "${candidate}": must be a relative workspace directory.`
    );
  }

  const normalized = path.posix
    .normalize(candidate.replace(/\\/g, "/"))
    .replace(/\/+$/, "");
  const segments = normalized.split("/").filter(Boolean);

  if (
    segments.length === 0 ||
    segments.includes(".") ||
    segments.includes("..")
  ) {
    throw new Error(
      `Invalid NEXT_DIST_DIR "${candidate}": path traversal or root references are not permitted.`
    );
  }

  const resolvedDist = path.resolve(rootDir, ...segments);
  const rootPrefix = rootDir.endsWith(path.sep) ? rootDir : `${rootDir}${path.sep}`;
  if (!resolvedDist.startsWith(rootPrefix)) {
    throw new Error(
      `Invalid NEXT_DIST_DIR "${candidate}": resolved directory escapes workspace root.`
    );
  }

  const distRel = segments.join("/");
  return {
    distRel,
    devDir: path.join(resolvedDist, "dev"),
    isDefault: distRel === ".next",
  };
}

/**
 * Resolves and strictly validates the target TCP port from CLI args (`--port`, `-p`) or `PORT` env.
 * @param {string[]} argv
 * @param {string | undefined} envPort
 * @returns {{ port: number, hasPortFlag: boolean }}
 */
function resolveDevPort(argv = [], envPort = process.env.PORT) {
  let cliPortRaw = null;
  let hasPortFlag = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-p" || arg === "--port") {
      hasPortFlag = true;
      cliPortRaw = argv[i + 1] ?? "";
      i++;
    } else if (arg.startsWith("--port=")) {
      hasPortFlag = true;
      cliPortRaw = arg.slice("--port=".length);
    } else if (arg.startsWith("-p=")) {
      hasPortFlag = true;
      cliPortRaw = arg.slice("-p=".length);
    }
  }

  const rawPort = cliPortRaw !== null ? cliPortRaw : envPort ?? "3003";
  if (!/^\d+$/.test(String(rawPort).trim())) {
    throw new Error(`Invalid dev server port "${rawPort}": must be an integer between 1 and 65535.`);
  }
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid dev server port "${rawPort}": must be between 1 and 65535.`);
  }

  return { port, hasPortFlag };
}

function buildNextDevArgs(extraArgs, port, hasPortFlag) {
  const hasBundlerFlag =
    extraArgs.includes("--webpack") || extraArgs.includes("--turbopack");
  return [
    "dev",
    ...(hasBundlerFlag ? [] : ["--webpack"]),
    ...(hasPortFlag ? [] : ["-p", String(port)]),
    ...extraArgs,
  ];
}

function main() {
  const extraArgs = process.argv.slice(2);
  let distInfo;
  let portInfo;

  try {
    distInfo = resolveValidatedDistDir(ROOT_DIR, process.env.NEXT_DIST_DIR);
    portInfo = resolveDevPort(extraArgs, process.env.PORT);
  } catch (err) {
    console.error(`[Dev Launcher] Aborted: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  const diagnostics = buildStartupDiagnostics({
    rootDir: ROOT_DIR,
    port: portInfo.port,
    distRel: distInfo.distRel,
    revision: resolveGitRevision(ROOT_DIR),
    freeBytes: os.freemem(),
    totalBytes: os.totalmem(),
  });
  for (const line of diagnostics.lines) console.log(line);
  if (diagnostics.lowMemory) {
    console.warn("[Dev Launcher] Less than 1 GiB of physical memory is available; compilation may fail under memory pressure.");
  }

  const probe = probeListeningPidsOnPort(portInfo.port);
  if (probe.pids.length > 0) {
    console.error(
      `[Dev Launcher] Aborted: port ${portInfo.port} is already in use by PID(s) ${probe.pids.join(", ")}. Stop the running server before starting a new dev instance.`
    );
    process.exit(1);
  }
  if (probe.error) {
    console.error(
      `[Dev Launcher] Aborted: could not verify port ${portInfo.port} status (${probe.error}).`
    );
    process.exit(1);
  }

  // Only recover an orphaned lock file after confirming zero listeners hold portInfo.port.
  const lockPath = path.join(distInfo.devDir, "lock");
  if (fs.existsSync(lockPath)) {
    try {
      fs.unlinkSync(lockPath);
      console.log(`[Dev Launcher] Removed orphaned ${distInfo.distRel}/dev/lock (port is idle).`);
    } catch (err) {
      console.error(
        `[Dev Launcher] Could not remove ${distInfo.distRel}/dev/lock (${err instanceof Error ? err.message : String(err)}); another Next process may hold it.`
      );
      process.exit(1);
    }
  }

  if (distInfo.isDefault) {
    cleanDevCache({
      all: false,
      force: false,
      rootDir: ROOT_DIR,
      port: portInfo.port,
      exitOnActive: true,
    });
  } else if (fs.existsSync(distInfo.devDir)) {
    fs.rmSync(distInfo.devDir, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 150,
    });
  }

  const nextBin = path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next");
  const nextArgs = buildNextDevArgs(extraArgs, portInfo.port, portInfo.hasPortFlag);
  const child = spawn(process.execPath, [nextBin, ...nextArgs], {
    cwd: ROOT_DIR,
    stdio: "inherit",
    env: process.env,
  });

  child.once("error", (err) => {
    console.error(`[Dev Launcher] Failed to start Next.js: ${err.message}`);
    process.exitCode = 1;
  });

  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      if (!child.killed) {
        child.kill(sig);
      }
    });
  }

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 0);
  });
}

if (require.main === module) {
  main();
}

module.exports = {
  resolveValidatedDistDir,
  resolveDevPort,
  buildNextDevArgs,
  buildStartupDiagnostics,
  resolveGitRevision,
};
