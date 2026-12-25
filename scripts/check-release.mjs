import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { parseEnv } from 'node:util'

const archive = process.argv[2]
const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const blocked =
  /(^|\/)(\.aws|\.data|\.env(?:\..*)?|id_rsa|id_ed25519)(\/|$)|\.(?:pdf|docx|sqlite(?:-wal|-shm)?|db|pem|key|pfx|log|tex)$/i
const findings = new Set()
for (const name of tracked) {
  if (name !== '.env.example' && blocked.test(name)) findings.add('Excluded file tracked in Git')
  if (!existsSync(name) || /\.(png|webp|jpg)$/.test(name)) continue
  const value = readFileSync(name, 'utf8')
  if (
    /(?:AKIA|ASIA)[A-Z0-9]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{36,}|sk-(?:proj-)?[A-Za-z0-9_-]{36,}/.test(
      value,
    )
  )
    findings.add('Potential secret in a tracked text file')
}
const allowed = [
  'PORT',
  'DATA_DIR',
  'AWS_REGION',
  'AWS_PROFILE',
  'BEDROCK_MODEL_ID',
  'ENABLE_BEDROCK',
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
  for (const name of [
    'dist/index.html',
    'server/index.ts',
    'shared/resume.ts',
    'package-lock.json',
    'package.json',
  ]) {
    if (!entries.includes(name)) findings.add('Incomplete release archive')
  }
}
if (findings.size) {
  for (const warning of findings) console.error(warning)
  process.exitCode = 1
} else console.log('Release checks passed. No excluded files or matching credentials detected.')
