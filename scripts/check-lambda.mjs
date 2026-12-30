// Exercise a clean, platform-native Lambda directory outside the checkout.
// A Windows result is a local compatibility check. CI repeats it on Linux x64.
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, unlinkSync } from 'node:fs'

const dir = mkdtempSync(join(tmpdir(), 'studio-lambda-'))
let runtime = dir
try {
  for (const file of ['package.json', 'package-lock.json']) copyFileSync(file, join(dir, file))
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      'ci',
      '--omit=dev',
      '--ignore-scripts',
      '--prefer-offline',
      '--no-audit',
      '--no-fund',
      '--no-bin-links',
    ],
    { cwd: dir, stdio: 'inherit' },
  )
  // npm ci installs the full production lock. Remove browser assets only
  // from this disposable installation. The website ships them in dist/.
  for (const id of [
    '@fontsource-variable/inter',
    '@tesseract.js-data/eng',
    'tesseract.js',
    'tesseract.js-core',
    'lucide-react',
    'react',
    'react-dom',
  ])
    rmSync(join(dir, 'node_modules', id), { recursive: true, force: true, maxRetries: 3 })
  const files = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z', 'server', 'shared'],
    { encoding: 'utf8' },
  ).split('\0')
  for (const file of files) {
    if (!/^(?:server|shared)\/[\w-]+\.(?:ts|mjs)$|^server\/fonts\/[\w-]+\.(?:ttf|txt)$/.test(file))
      continue
    if (['server/backup.ts', 'server/index.ts', 'server/grants.ts'].includes(file)) continue
    const path = join(dir, file)
    mkdirSync(dirname(path), { recursive: true })
    copyFileSync(file, path)
  }
  let bytes = 0
  for (const file of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (
      file.isSymbolicLink() ||
      /^(?:\.env(?:\..*)?|\.npmrc|\.aws|\.data|.*\.(?:key|pem|sqlite|db|log|dump))$/i.test(file.name)
    )
      throw new Error('Unexpected Lambda package entry')
    if (file.isFile()) {
      const path = join(file.parentPath, file.name)
      if (file.name.endsWith('.map')) unlinkSync(path)
      else bytes += statSync(path).size
    }
  }
  console.log(
    'Uncompressed runtime size',
    Math.ceil(bytes / 1048576),
    'MiB',
    process.platform,
    process.arch,
  )
  if (bytes >= 250 * 1024 * 1024) throw new Error('Lambda package exceeds the uncompressed zip limit')
  if (process.argv.includes('--archive')) {
    if (process.platform !== 'linux' || process.arch !== 'x64')
      throw new Error('Build the Lambda archive on Linux x64.')
    const archive = join(dir, 'lambda.zip')
    execFileSync(
      'zip',
      ['-q', '-r', archive, 'server', 'shared', 'node_modules', 'package.json', 'package-lock.json'],
      { cwd: dir },
    )
    runtime = mkdtempSync(join(tmpdir(), 'studio-unpacked-'))
    execFileSync('unzip', ['-q', archive, '-d', runtime])
  }
  const smoke = join(runtime, 'smoke.mjs')
  copyFileSync('scripts/lambda-smoke.mjs', smoke)
  execFileSync(
    process.execPath,
    ['--no-experimental-require-module', '--no-experimental-detect-module', smoke],
    {
      cwd: runtime,
      stdio: 'inherit',
      timeout: 60000,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TEMP: dir,
        TMP: dir,
        AWS_EC2_METADATA_DISABLED: 'true',
      },
    },
  )
  if (runtime !== dir) {
    mkdirSync('output', { recursive: true })
    copyFileSync(join(dir, 'lambda.zip'), resolve('output/lambda.zip'))
  }
} finally {
  if (runtime !== dir) rmSync(runtime, { recursive: true, force: true, maxRetries: 3 })
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
}
