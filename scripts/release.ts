/**
 * `bun run release` — cut a documented release.
 *
 *   bun run release patch|minor|major|X.Y.Z[-pre] [flags]
 *   bun run release notes <version>
 *
 * What it does for a release:
 *   1. Preflight: clean tree, expected branch, in sync with origin, tag unused.
 *   2. Promote `## [Unreleased]` in CHANGELOG.md to `## [X.Y.Z] - YYYY-MM-DD`.
 *   3. Bump `version` in package.json.
 *   4. Run `bun run verify` (skip with --no-verify).
 *   5. Commit `chore(release): vX.Y.Z`, create an annotated tag, push branch + tag.
 *
 * Flags:
 *   --dry-run            print what would change, write nothing
 *   --no-verify          skip the full `bun run verify` gate
 *   --no-push            commit and tag locally, do not push
 *   --allow-branch <b>   allow releasing from a branch other than main
 *
 * `notes <version>` prints that CHANGELOG section, which is what
 * `.github/workflows/release.yml` publishes as the GitHub Release body.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkgPath = path.join(root, 'package.json')
const changelogPath = path.join(root, 'CHANGELOG.md')

const DIM = (s: string) => `\x1b[2m${s}\x1b[0m`
const OK = (s: string) => `\x1b[32m✓\x1b[0m ${s}`
const WARN = (s: string) => `\x1b[33m!\x1b[0m ${s}`

function fail(message: string): never {
  console.error(`\x1b[31m✗\x1b[0m ${message}`)
  process.exit(1)
}

function run(cmd: string, args: string[], label: string): void {
  console.log(`${DIM('›')} ${cmd} ${args.join(' ')}`)
  const res = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' })
  if (res.error) fail(`${label}: ${res.error.message}`)
  if (res.status !== 0) fail(`${label} exited with code ${res.status}`)
}

function capture(cmd: string, args: string[]): string {
  const res = spawnSync(cmd, args, { cwd: root, encoding: 'utf8' })
  if (res.error) fail(`${cmd}: ${res.error.message}`)
  if (res.status !== 0) fail(`${cmd} ${args.join(' ')} failed: ${res.stderr.trim()}`)
  return res.stdout.trim()
}

function tryCapture(cmd: string, args: string[]): string | undefined {
  const res = spawnSync(cmd, args, { cwd: root, encoding: 'utf8' })
  return res.status === 0 ? res.stdout.trim() : undefined
}

const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?$/

function repoSlug(): string {
  const remote = tryCapture('git', ['remote', 'get-url', 'origin'])
  if (!remote) fail('No git remote named "origin"; cannot build changelog links.')
  const match = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(remote)
  if (!match?.[1]) fail(`Could not derive a GitHub repo from origin: ${remote}`)
  return match[1]
}

/**
 * Check runs that must be green on the exact commit being released.
 * Keep in sync with the required checks on the `Protect main` ruleset.
 */
const REQUIRED_CHECKS = [
  'verify',
  'Browser E2E (Production Docker Container)',
  'OpenBao 2.2 API Integration',
  'OpenBao 2.5 API Integration',
  'OpenBao latest API Integration',
]

interface CheckRun {
  name: string
  status: string
  conclusion: string | null
}

function fetchCheckRuns(slug: string, sha: string): CheckRun[] | undefined {
  const res = spawnSync(
    'gh',
    [
      'api',
      `repos/${slug}/commits/${sha}/check-runs?per_page=100`,
      '--jq',
      '[.check_runs[] | {name,status,conclusion}]',
    ],
    { cwd: root, encoding: 'utf8' },
  )
  if (res.status !== 0 || !res.stdout) return undefined
  try {
    return JSON.parse(res.stdout) as CheckRun[]
  } catch {
    return undefined
  }
}

/**
 * A release is only proper when the commit it tags is already proven: typechecked, linted,
 * unit-tested, built, exercised in a browser against the production container, and checked
 * against every supported OpenBao version.
 */
async function waitForCi(slug: string, sha: string, timeoutMs: number): Promise<void> {
  const short = sha.slice(0, 7)
  const started = Date.now()
  let lastPrint = 0
  for (;;) {
    const checks = fetchCheckRuns(slug, sha)
    if (!checks) {
      fail(`Could not read GitHub check runs for ${short}. Is \`gh\` installed and authenticated?`)
    }
    const byName = new Map(checks.map((check) => [check.name, check]))
    const failed = REQUIRED_CHECKS.filter((name) => {
      const check = byName.get(name)
      return check?.status === 'completed' && check.conclusion !== 'success'
    })
    if (failed.length > 0) {
      fail(`CI is red on ${short}: ${failed.join(', ')}. Fix main before releasing.`)
    }
    const waiting = REQUIRED_CHECKS.filter((name) => byName.get(name)?.status !== 'completed')
    if (waiting.length === 0) {
      console.log(OK(`CI green on ${short} (${REQUIRED_CHECKS.length} required checks)`))
      return
    }
    if (Date.now() - started > timeoutMs) {
      fail(
        `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for CI on ${short}: ${waiting.join(', ')}.\n` +
          '  Push the changelog commit and let the suite finish, then re-run (or --skip-ci-check).',
      )
    }
    if (Date.now() - lastPrint > 60_000) {
      console.log(`${DIM('›')} waiting for CI on ${short}: ${waiting.join(', ')}`)
      lastPrint = Date.now()
    }
    await Bun.sleep(10_000)
  }
}

interface Section {
  /** Index of the `## [` heading line. */
  start: number
  /** Index where the next `## [` heading starts (or end of file). */
  end: number
  body: string
}

function findSection(markdown: string, label: string): Section | undefined {
  const headings = [...markdown.matchAll(/^## \[([^\]]+)\][^\n]*$/gm)]
  const index = headings.findIndex((heading) => heading[1] === label)
  if (index === -1) return undefined
  const heading = headings[index]!
  const start = heading.index!
  const end = headings[index + 1]?.index ?? markdown.length
  const contentStart = start + heading[0].length
  return { start, end, body: markdown.slice(contentStart, end) }
}

/** Link references at the bottom of the file are not part of a section's body. */
function trimLinkRefs(text: string): string {
  const match = /^\[[^\]]+\]: \S+$/m.exec(text)
  return (match ? text.slice(0, match.index) : text).trim()
}

function hasEntries(body: string): boolean {
  return /^\s*[-*] \S/m.test(body)
}

function bumpVersion(current: string, kind: 'patch' | 'minor' | 'major'): string {
  const match = SEMVER.exec(current)
  if (!match) fail(`package.json version "${current}" is not valid semver.`)
  let major = Number(match[1])
  let minor = Number(match[2])
  let patch = Number(match[3])
  if (kind === 'major') {
    major += 1
    minor = 0
    patch = 0
  } else if (kind === 'minor') {
    minor += 1
    patch = 0
  } else {
    patch += 1
  }
  return `${major}.${minor}.${patch}`
}

function nextVersion(current: string, target: string): string {
  if (target === 'patch' || target === 'minor' || target === 'major') {
    return bumpVersion(current, target)
  }
  if (!SEMVER.test(target)) fail(`"${target}" is not a semver version or bump type.`)
  if (target === current) fail(`Version ${current} is already in package.json.`)
  return target
}

function releaseBlock(version: string, date: string, body: string): string {
  return `## [Unreleased]\n\n## [${version}] - ${date}\n\n${body}\n\n`
}

function applyRelease(markdown: string, version: string, date: string): string {
  const section = findSection(markdown, 'Unreleased')
  if (!section) fail('CHANGELOG.md is missing a "## [Unreleased]" section.')
  const body = trimLinkRefs(section.body)
  if (!hasEntries(body)) {
    fail('CHANGELOG.md "## [Unreleased]" has no bullet entries; nothing to release.')
  }
  const rest = markdown.slice(section.end).replace(/^\n+/, '')
  return `${markdown.slice(0, section.start)}${releaseBlock(version, date, body)}${rest}`
}

function applyLinks(markdown: string, version: string, tag: string, slug: string): string {
  const base = `https://github.com/${slug}`
  const unreleasedLink = `[Unreleased]: ${base}/compare/${tag}...HEAD`
  const versionLink = `[${version}]: ${base}/releases/tag/${tag}`
  let out = markdown
  if (/^\[Unreleased\]: .*$/m.test(out)) {
    out = out.replace(/^\[Unreleased\]: .*$/m, unreleasedLink)
  } else {
    out = `${out.trimEnd()}\n\n${unreleasedLink}`
  }
  const versionLinkPattern = new RegExp(
    `^\\[${version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]: `,
    'm',
  )
  if (!versionLinkPattern.test(out)) {
    out = out.replace(/^\[Unreleased\]: .*$/m, (line) => `${line}\n${versionLink}`)
  }
  return out
}

function printNotes(version: string): void {
  const markdown = readFileSync(changelogPath, 'utf8')
  const section = findSection(markdown, version)
  if (!section) fail(`CHANGELOG.md has no "## [${version}]" section.`)
  const body = trimLinkRefs(section.body)
  if (!body) fail(`CHANGELOG.md section for ${version} is empty.`)
  process.stdout.write(`${body}\n`)
}

interface Options {
  target?: string
  dryRun: boolean
  verify: boolean
  ciCheck: boolean
  ciTimeoutMs: number
  push: boolean
  branch: string
}

function parseArgs(argv: string[]): Options {
  const options: Options = {
    dryRun: false,
    verify: true,
    ciCheck: true,
    ciTimeoutMs: 900_000,
    push: true,
    branch: 'main',
  }
  const positional: string[] = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!
    if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--no-verify') options.verify = false
    else if (arg === '--skip-ci-check') options.ciCheck = false
    else if (arg === '--no-push') options.push = false
    else if (arg === '--ci-timeout') {
      const seconds = Number(argv[i + 1])
      if (!Number.isFinite(seconds) || seconds <= 0) fail('--ci-timeout needs a positive number.')
      options.ciTimeoutMs = seconds * 1000
      i += 1
    } else if (arg === '--allow-branch') {
      const branch = argv[i + 1]
      if (!branch) fail('--allow-branch needs a branch name.')
      options.branch = branch
      i += 1
    } else if (arg === '-h' || arg === '--help') {
      printUsage()
      process.exit(0)
    } else if (arg.startsWith('-')) fail(`Unknown flag: ${arg}`)
    else positional.push(arg)
  }
  if (positional.length > 1) fail(`Expected one version argument, got: ${positional.join(' ')}`)
  options.target = positional[0]
  return options
}

function printUsage(): void {
  console.log(`Usage:
  bun run release <patch|minor|major|X.Y.Z[-pre]> [--dry-run] [--no-verify] [--no-push]
  bun run release notes <version>
  bun run release check [--ci-timeout <sec>]

Flags:
  --dry-run           show the planned version, files and notes; write nothing
  --no-verify         skip \`bun run verify\`
  --skip-ci-check     skip the required-check gate (offline drills only)
  --ci-timeout <sec>  how long to wait for required checks (default 900)
  --no-push           commit and tag locally without pushing
  --allow-branch <b>  release from a branch other than main

\`check\` waits for the required checks on HEAD and exits — useful before a release or in support.`)
}

async function release(options: Options): Promise<void> {
  const target = options.target
  if (!target) {
    printUsage()
    fail('Missing version argument.')
  }

  const slug = repoSlug()
  const current = (JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string }).version
  const version = nextVersion(current, target)
  const tag = `v${version}`
  const date = new Date().toISOString().slice(0, 10)
  const notes = (() => {
    const markdown = readFileSync(changelogPath, 'utf8')
    const section = findSection(markdown, 'Unreleased')
    if (!section) fail('CHANGELOG.md is missing a "## [Unreleased]" section.')
    const body = trimLinkRefs(section.body)
    if (!hasEntries(body)) {
      fail(
        'CHANGELOG.md "## [Unreleased]" has no bullet entries. Document the release before cutting it.',
      )
    }
    return body
  })()

  console.log(`\n${DIM('current')} ${current}  ${DIM('next')} ${version}  ${DIM('tag')} ${tag}\n`)

  if (options.dryRun) {
    console.log(`${WARN('dry run — nothing written')}`)
    console.log(`\n${DIM('--- package.json ---')}\n"version": "${version}"`)
    console.log(`\n${DIM(`--- CHANGELOG.md ---`)}\n${releaseBlock(version, date, notes)}`)
    if (options.ciCheck) {
      console.log(`\n${DIM(`--- required checks on HEAD ---`)}\n${REQUIRED_CHECKS.join('\n')}`)
    }
    return
  }

  const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD'])
  if (branch !== options.branch) {
    fail(`On branch "${branch}" but releases come from "${options.branch}" (see --allow-branch).`)
  }
  if (capture('git', ['status', '--porcelain'])) {
    fail('Working tree is dirty. Commit or stash first.')
  }
  if (tryCapture('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`])) {
    fail(`Tag ${tag} already exists locally.`)
  }
  if (options.push) {
    console.log(`${DIM('›')} git fetch origin ${branch}`)
    run('git', ['fetch', '--quiet', 'origin', branch], 'git fetch')
    const local = capture('git', ['rev-parse', 'HEAD'])
    const remote = tryCapture('git', ['rev-parse', `origin/${branch}`])
    if (remote && remote !== local)
      fail(`HEAD is not in sync with origin/${branch}. Pull or push first.`)
    if (tryCapture('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`])) {
      fail(`Tag ${tag} already exists on origin.`)
    }
  }

  if (options.ciCheck) {
    await waitForCi(slug, capture('git', ['rev-parse', 'HEAD']), options.ciTimeoutMs)
  } else {
    console.log(WARN('skipped the required-check gate (--skip-ci-check)'))
  }

  // Promote Unreleased → release, bump version, and keep changelog links current.
  const changelog = readFileSync(changelogPath, 'utf8')
  const released = applyLinks(applyRelease(changelog, version, date), version, tag, slug)
  const pkg = readFileSync(pkgPath, 'utf8').replace(/("version":\s*")[^"]+(")/, `$1${version}$2`)

  writeFileSync(pkgPath, pkg)
  writeFileSync(changelogPath, released)
  console.log(OK(`promoted Unreleased → ${version}, bumped package.json`))

  if (options.verify) {
    const res = spawnSync('bun', ['run', 'verify'], { cwd: root, stdio: 'inherit' })
    if (res.status !== 0) {
      capture('git', ['checkout', '--', 'package.json', 'CHANGELOG.md'])
      fail('verify failed; reverted package.json and CHANGELOG.md.')
    }
  } else {
    console.log(WARN('skipped bun run verify (--no-verify)'))
  }

  run('git', ['add', 'package.json', 'CHANGELOG.md'], 'git add')
  run('git', ['commit', '-m', `chore(release): ${tag}`], 'git commit')
  run('git', ['tag', '-a', tag, '-m', tag, '-m', notes], 'git tag')

  if (options.push) {
    run('git', ['push', 'origin', branch], 'git push branch')
    run('git', ['push', 'origin', tag], 'git push tag')
    console.log(
      `\n${OK(`released ${tag}`)}\n  changelog  https://github.com/${slug}/blob/${branch}/CHANGELOG.md\n  release    https://github.com/${slug}/releases/tag/${tag}\n  image      ghcr.io/${slug}:${version}`,
    )
  } else {
    console.log(
      `\n${OK(`committed and tagged ${tag} locally`)}\n  push with: git push origin ${branch} && git push origin ${tag}`,
    )
  }
}

const argv = process.argv.slice(2)
if (argv[0] === 'notes') {
  const version = argv[1]
  if (!version) fail('Usage: bun run release notes <version>')
  printNotes(version)
} else if (argv[0] === 'check') {
  const options = parseArgs(argv.slice(1))
  await waitForCi(repoSlug(), capture('git', ['rev-parse', 'HEAD']), options.ciTimeoutMs)
} else {
  await release(parseArgs(argv))
}
