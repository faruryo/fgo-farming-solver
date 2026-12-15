/**
 * Lightweight Cloudflare Workers runtime smoke test.
 *
 * Boots the built `.open-next/worker.js` bundle inside local `wrangler dev`,
 * probes critical routes (`/`, `/api/dashboard-meta`, `/servants/100100`),
 * and fails if any route returns 5xx / fails to respond or if Wrangler logs
 * an uncaught Worker runtime exception (`[wrangler:error]`).
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

export const DEFAULT_SMOKE_ROUTES = [
  { path: '/', maxStatus: 399 },
  { path: '/api/dashboard-meta', maxStatus: 399 },
  { path: '/servants/100100', maxStatus: 499 },
]

const STARTUP_TIMEOUT_MS = 30_000
const REQUEST_TIMEOUT_MS = 15_000
const SHUTDOWN_GRACE_MS = 3_000
const POLL_INTERVAL_MS = 250
const LOOPBACK_HOST = 'localhost'

/**
 * @typedef {{ path: string, maxStatus: number }} SmokeRouteSpec
 * @typedef {{ path: string, status: number | null, maxStatus: number, durationMs: number, error?: string }} SmokeRouteResult
 */

/**
 * Extract uncaught Worker exception lines from Wrangler output.
 * @param {string} logs
 * @returns {string[]}
 */
export function extractWranglerErrors(logs) {
  return logs
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes('[wrangler:error]'))
}

/**
 * Evaluate route probe results and Wrangler logs, returning failure messages.
 * @param {readonly SmokeRouteResult[]} results
 * @param {string} logs
 * @returns {string[]}
 */
export function evaluateSmokeResults(results, logs) {
  /** @type {string[]} */
  const failures = []

  for (const result of results) {
    if (result.error) {
      failures.push(`${result.path}: request failed (${result.error})`)
    } else if (result.status === null || result.status < 200 || result.status > result.maxStatus) {
      failures.push(
        `${result.path}: unexpected HTTP status ${String(result.status)} (expected 200..${result.maxStatus})`,
      )
    }
  }

  const wranglerErrors = extractWranglerErrors(logs)
  for (const errLine of wranglerErrors) {
    failures.push(`Wrangler runtime exception: ${errLine}`)
  }

  return failures
}

/**
 * Format a concise, actionable failure report including captured Wrangler logs.
 * @param {readonly string[]} failures
 * @param {string} logs
 * @returns {string}
 */
export function formatSmokeFailure(failures, logs) {
  const lines = ['Cloudflare Workers smoke test failed:', ...failures.map((f) => `  - ${f}`)]
  const trimmedLogs = logs.trim()
  if (trimmedLogs.length > 0) {
    lines.push('', '--- Wrangler logs ---', trimmedLogs)
  }
  return lines.join('\n')
}

/**
 * Allocate an ephemeral free TCP port on loopback.
 * @returns {Promise<number>}
 */
async function getFreePort() {
  return new Promise((resolvePort, rejectPort) => {
    const server = createServer()
    server.unref()
    server.on('error', rejectPort)
    server.listen(0, LOOPBACK_HOST, () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close()
        rejectPort(new Error('Failed to allocate ephemeral port'))
        return
      }
      const { port } = address
      server.close(() => resolvePort(port))
    })
  })
}

/**
 * Poll until Wrangler signals readiness or exits prematurely.
 * @param {() => boolean} isReady
 * @param {() => number | null} getExitCode
 * @param {number} timeoutMs
 */
async function waitForWranglerReady(isReady, getExitCode, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (isReady()) return
    const exitCode = getExitCode()
    if (exitCode !== null) {
      throw new Error(`wrangler dev exited prematurely with code ${exitCode}`)
    }
    await delay(POLL_INTERVAL_MS)
  }
  throw new Error(`wrangler dev did not become ready within ${timeoutMs}ms`)
}

/**
 * Probe a single route against the running local Worker.
 * @param {string} baseUrl
 * @param {SmokeRouteSpec} route
 * @returns {Promise<SmokeRouteResult>}
 */
async function probeRoute(baseUrl, route) {
  const startedAt = Date.now()
  try {
    const response = await fetch(`${baseUrl}${route.path}`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    // Drain body so Miniflare completes the invocation cleanly.
    await response.arrayBuffer()
    return {
      path: route.path,
      status: response.status,
      maxStatus: route.maxStatus,
      durationMs: Date.now() - startedAt,
    }
  } catch (error) {
    return {
      path: route.path,
      status: null,
      maxStatus: route.maxStatus,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

/**
 * Terminate the spawned Wrangler process cleanly.
 * @param {import('node:child_process').ChildProcess} child
 */
async function stopChildProcess(child) {
  if (child.exitCode !== null || child.killed) return
  const exited = new Promise((done) => {
    child.once('exit', done)
  })
  child.kill('SIGTERM')
  const timedOut = await Promise.race([
    exited.then(() => false),
    delay(SHUTDOWN_GRACE_MS).then(() => true),
  ])
  if (timedOut && child.exitCode === null) {
    child.kill('SIGKILL')
    await exited
  }
}

/**
 * Start local `wrangler dev` and track its readiness, exit code, and output logs.
 * @param {string} rootDir
 * @param {number} port
 */
function startWranglerDev(rootDir, port) {
  const wranglerBin = resolve(rootDir, 'node_modules/wrangler/bin/wrangler.js')
  let logs = ''
  let ready = false
  /** @type {number | null} */
  let exitCode = null

  const child = spawn(
    process.execPath,
    [
      wranglerBin,
      'dev',
      '--port',
      String(port),
      '--ip',
      LOOPBACK_HOST,
      '--show-interactive-dev-session=false',
    ],
    {
      cwd: rootDir,
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )

  const onChunk = (/** @type {Buffer} */ chunk) => {
    const text = chunk.toString('utf8')
    logs += text
    if (text.includes('Ready on http://')) {
      ready = true
    }
  }
  child.stdout?.on('data', onChunk)
  child.stderr?.on('data', onChunk)
  child.once('exit', (code) => {
    exitCode = code ?? 1
  })

  return {
    child,
    getLogs: () => logs,
    isReady: () => ready,
    getExitCode: () => exitCode,
  }
}

/**
 * Run the Workers runtime smoke test against `.open-next/worker.js`.
 * @param {string} [rootDir]
 * @param {readonly SmokeRouteSpec[]} [routes]
 */
export async function runWorkerSmokeTest(
  rootDir = process.cwd(),
  routes = DEFAULT_SMOKE_ROUTES,
) {
  const port = await getFreePort()
  const baseUrl = `http://${LOOPBACK_HOST}:${port}`
  const wrangler = startWranglerDev(rootDir, port)

  try {
    await waitForWranglerReady(wrangler.isReady, wrangler.getExitCode, STARTUP_TIMEOUT_MS)

    /** @type {SmokeRouteResult[]} */
    const results = []
    for (const route of routes) {
      const result = await probeRoute(baseUrl, route)
      results.push(result)
      console.log(
        `[smoke:worker] GET ${result.path} -> ${result.status ?? 'ERR'} (${result.durationMs}ms)`,
      )
    }

    // Allow any trailing Wrangler error log lines to flush.
    await delay(300)

    const failures = evaluateSmokeResults(results, wrangler.getLogs())
    if (failures.length > 0) {
      throw new Error(formatSmokeFailure(failures, wrangler.getLogs()))
    }

    console.log(
      `[smoke:worker] Passed: ${results.length} route(s) responded without Worker exceptions.`,
    )
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Cloudflare Workers smoke test failed:')) {
      throw error
    }
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(formatSmokeFailure([reason], wrangler.getLogs()), { cause: error })
  } finally {
    await stopChildProcess(wrangler.child)
  }
}

const isMainModule =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMainModule) {
  try {
    await runWorkerSmokeTest()
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
