import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync, lstatSync } from 'node:fs'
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
  /(^|\/)(\.aws|\.data|\.env(?:\..*)?|id_rsa|id_ed25519)(\/|$)|\.(?:pdf|docx|sqlite(?:-wal|-shm)?|db|pem|key|pfx|log|tex)$/i
const findings = new Set()
for (const name of sourceFiles) {
  if (name !== '.env.example' && blocked.test(name)) {
    findings.add('Excluded file in source tree')
    continue
  }
  if (!existsSync(name) || /\.(png|webp|jpg|ttf|gz|tgz|zip)$/i.test(name) || !lstatSync(name).isFile())
    continue
  const value = readFileSync(name, 'utf8')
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
  'AWS_REGION',
  'AWS_PROFILE',
  'BEDROCK_MODEL_ID',
  'ENABLE_BEDROCK',
  'KIMI_VISUAL_REVIEW',
  'STUDIO_TIMINGS',
  'AI_UNLIMITED_USER_IDS',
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
  for (const name of [
    ...sourceFiles.filter((name) => /^(?:server|shared)\/.+\.ts$/.test(name) && existsSync(name)),
    'dist/index.html',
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
