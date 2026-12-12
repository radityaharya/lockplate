/**
 * `bun dev` — bring up everything the UI needs, then run Vite.
 *
 *   1. docker compose up -d --wait   (OpenBao dev server + PostgreSQL, healthchecked)
 *   2. seed demo data                (only when OpenBao is empty; dev-mode OpenBao is in-memory)
 *   3. vite dev server               (foreground; Ctrl+C stops Vite, containers keep running)
 *
 * Flags / env:
 *   --no-docker      skip step 1–2 (use an OpenBao you already run; set OPENBAO_URL for seeding)
 *   --seed           force re-seed even if data exists
 *   --no-seed        never seed
 *   Extra args are passed through to Vite, e.g. `bun dev --host 0.0.0.0 --port 5174`.
 *   Stop the stack with `bun run bao:down`.
 */
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const composeFile = path.join(root, 'docker/docker-compose.yml')
const BAO_ADDR = (process.env.OPENBAO_URL ?? 'http://127.0.0.1:8200').replace(/\/$/, '')
const BAO_TOKEN = process.env.OPENBAO_TOKEN ?? 'dev-root-token'

const argv = process.argv.slice(2)
const flags = new Set(argv.filter((a) => ['--no-docker', '--seed', '--no-seed'].includes(a)))
const viteArgs = argv.filter((a) => !flags.has(a))

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`
const ok = (s: string) => console.log(`\x1b[32m✓\x1b[0m ${s}`)
const step = (s: string) => console.log(`${dim('›')} ${s}`)
const fail = (s: string): never => {
  console.error(`\x1b[31m✗\x1b[0m ${s}`)
  process.exit(1)
}

function run(cmd: string, args: string[], label: string) {
  const res = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' })
  if (res.error) fail(`${label}: ${res.error.message}`)
  if (res.status !== 0) fail(`${label} exited with code ${res.status}`)
}

async function openbaoHasData(): Promise<boolean> {
  try {
    const res = await fetch(`${BAO_ADDR}/v1/secret/metadata/?list=true`, {
      headers: { 'X-Vault-Token': BAO_TOKEN },
    })
    if (res.status !== 200) return false
    const body = (await res.json()) as { data?: { keys?: string[] } }
    return (body.data?.keys?.length ?? 0) > 0
  } catch {
    return false
  }
}

async function main() {
  if (!flags.has('--no-docker')) {
    const docker = spawnSync('docker', ['info'], { stdio: 'ignore' })
    if (docker.error || docker.status !== 0) {
      fail(
        'Docker is not running. Start Docker, or use `bun dev --no-docker` with your own OpenBao.',
      )
    }
    step('Starting OpenBao + PostgreSQL (docker compose)…')
    run('docker', ['compose', '-f', composeFile, 'up', '-d', '--wait'], 'docker compose up')
    ok(`OpenBao ready at ${BAO_ADDR}`)

    if (flags.has('--no-seed')) {
      step('Skipping seed (--no-seed)')
    } else if (!flags.has('--seed') && (await openbaoHasData())) {
      ok('OpenBao already has data — skipping seed (use `bun dev --seed` to re-seed)')
    } else {
      step('Seeding demo data…')
      run(process.execPath, ['run', path.join(root, 'docker/seed.ts')], 'seed')
      ok('Seeded')
    }
  }

  step('Starting Vite…')
  console.log(
    dim(`  Sign in with token ${BAO_TOKEN}. Stop the stack later with \`bun run bao:down\`.\n`),
  )
  const vite = spawn(process.execPath, ['--bun', 'vite', ...viteArgs], {
    cwd: root,
    stdio: 'inherit',
  })
  const forward = (sig: NodeJS.Signals) => () => vite.kill(sig)
  process.on('SIGINT', forward('SIGINT'))
  process.on('SIGTERM', forward('SIGTERM'))
  vite.on('exit', (code) => process.exit(code ?? 0))
}

void main()
