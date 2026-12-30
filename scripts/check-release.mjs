import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, existsSync, lstatSync } from 'node:fs'
import { parseEnv } from 'node:util'

const archive = process.argv[2]
// Local packaging includes new source files even before they are staged.
// Respect the same exclusions as Git so local data and .env stay private.
const sourceFiles = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  {
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter(Boolean)
const blocked =
  /(^|\/)(\.neon|\.aws|\.data|\.env(?:\..*)?|id_rsa|id_ed25519)(\/|$)|\.(?:dump|pdf|docx|sqlite(?:-wal|-shm)?|db|pem|key|pfx|log|tex)$/i
const findings = new Set()
for (const name of sourceFiles) {
  if (name !== '.env.example' && blocked.test(name)) {
    findings.add('Excluded file in source tree')
    continue
  }
  if (!existsSync(name) || /\.(png|webp|jpg|ttf|gz|tgz|zip)$/i.test(name) || !lstatSync(name).isFile())
    continue
  const value = readFileSync(name, 'utf8')
  if (/postgres(?:ql)?:\/\/[^\s/]+:[^\s@/]+@[^\s/]*\.neon\.tech/i.test(value))
    findings.add('Potential database credential in source')
  if (
    /(?:AKIA|ASIA)[A-Z0-9]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36,}|sk-(?:proj-)?[A-Za-z0-9_-]{36,}/.test(
      value,
    )
  )
    findings.add('Potential secret in a source file')
}
const allowed = [
  'PORT',
  'DATA_DIR',
  'DATABASE_URL',
  'DIRECT_DATABASE_URL',
  'AI_PRICE_REVISION',
  'AI_ATTEMPT_MICROS',
  'AI_DAILY_MICROS',
  'AWS_REGION',
  'BEDROCK_REGION',
  'STUDIO_ORIGIN_SECRET',
  'AWS_PROFILE',
  'BEDROCK_MODEL_ID',
  'ENABLE_BEDROCK',
  'KIMI_VISUAL_REVIEW',
  'STUDIO_TIMINGS',
  'BETTER_AUTH_SECRET',
  'SES_REGION',
  'SES_FROM',
  'STUDIO_LOCAL_MAIL',
  'AUTH_DAILY_EMAILS',
  'STUDIO_OTP_RECIPIENT',
  ...['GOOGLE', 'GITHUB', 'LINKEDIN'].flatMap((name) => [name + '_CLIENT_ID', name + '_CLIENT_SECRET']),
  'AI_SHARED_DAILY_CALLS',
  'PUBLIC_ORIGIN',
]
for (const file of ['.env', '.env.example']) {
  if (!existsSync(file)) continue
  const config = parseEnv(readFileSync(file, 'utf8'))
  if (Object.keys(config).some((key) => !allowed.includes(key)))
    findings.add(
      'Review unrecognized environment variables in ' +
        file +
        '. Store credentials outside the repository.',
    )
}
if (archive) {
  const entries = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean)
  for (const name of entries) {
    if (
      blocked.test(name) ||
      name.includes('..') ||
      !/^(?:dist\/|server\/|shared\/|package(?:-lock)?\.json$)/.test(name)
    )
      findings.add('Unexpected file in release archive')
  }
  const packaged = new Set(entries)
  const assets = new Set()
  if (packaged.has('dist/index.html')) {
    // Check the actual entry point even when inspecting an archive on a
    // machine without a local build. Read only to stdout, never extract to disk.
    const html = execFileSync('tar', ['-xOzf', archive, 'dist/index.html'], { encoding: 'utf8' })
    for (const [, url] of html.matchAll(/\b(?:src|href)=["'](\/assets\/[^"']+)["']/g))
      assets.add('dist' + url)
    if (!assets.size) findings.add('Missing browser assets in the release entry point')
    // During packaging also cover lazy imports, fonts and the PDF worker,
    // which are not all linked from index.html.
    if (
      existsSync('dist/assets') &&
      existsSync('dist/index.html') &&
      readFileSync('dist/index.html', 'utf8') === html
    ) {
      for (const name of readdirSync('dist/assets')) assets.add('dist/assets/' + name)
    }
  }
  for (const name of [
    ...sourceFiles.filter((name) => /^(?:server|shared)\/.+\.(ts|sql|mjs)$/.test(name) && existsSync(name)),
    ...sourceFiles
      .filter((name) => name.startsWith('public/') && existsSync(name))
      .map((name) => name.replace(/^public\//, 'dist/')),
    ...assets,
    'dist/index.html',
    'dist/reader/worker.min.js',
    'dist/reader/core.js',
    'dist/reader/eng.traineddata.gz',
    'dist/reader/LICENSE.txt',
    'dist/reader/worker.min.js.LICENSE.txt',
    'dist/source-sans-LICENSE.txt',
    'server/fonts/BIZUDPGothic-Regular.ttf',
    'server/fonts/BIZUDPGothic-Bold.ttf',
    'server/fonts/BIZUDPGothic-OFL.txt',
    'server/renderWorker.ts',
    'server/renderQueue.ts',
    'server/modelTurn.ts',
    'server/turnMetrics.ts',
    'server/conversation.ts',
    'server/passage.ts',
    'server/visualReview.ts',
    'shared/chat.ts',
    'server/index.ts',
    'shared/resume.ts',
    'package-lock.json',
    'package.json',
  ]) {
    if (!packaged.has(name)) findings.add('Incomplete release archive')
  }
}
if (findings.size) {
  for (const warning of findings) console.error(warning)
  process.exitCode = 1
} else console.log('Release checks passed. No excluded files or matching credentials detected.')
