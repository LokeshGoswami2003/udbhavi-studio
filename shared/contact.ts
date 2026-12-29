// Some PDF icon fonts extract as ordinary letters. Only discard standalone
// artifacts when several occur alongside recognizable contact information.
export function contactItems(text: string) {
  // A Word header can be a single run. Preserve spaces within a place or
  // phone number and split only complete, recognizable contact tokens.
  const token = /(?:https?:\/\/|www\.|(?:linkedin|github)\.com\/)[^\s|•·]+|[\w.%+-]+@[\w.-]+\.[a-z]{2,}|\+?\(?\d(?:[ ().-]*\d){6,14}|\b(?:LinkedIn|GitHub|GitLab|Portfolio|Website)\b(?=\s|$|[|•·])/gi
  const parts = text
    .replace(/(https?:\/\/[^\s|]+[\/-])\r?\n[ \t]*(?=[\w-]+[ \t]*(?:$|\r?\n|[|•·]))/gi, '$1')
    .replace(/\b(?:email|e-mail|tel|phone|mobile|location|address)\s*:\s*(?=\S)/gi, '')
    .replace(token, (match, offset, source) => {
      if (offset && !/[\s|•·,;:]/.test(source[offset-1])) return match
      return ' | ' + match + ' | '
    })
    .replace(/[\ue000-\uf8ff\ufffd\u0000-\u001f]/g, ' | ')
    .split(/[|•·]/)
    .map((s) => s.trim().replace(/^(?:[◆✉☎✆]|📍|📞|🔗|📧)\ufe0f?\s*/u, ''))
    .map(s => s.replace(/^[,;]\s*|[,;]$/g, '').trim())
    .filter(Boolean)
  const labels = new Set(parts.flatMap(s => {
    const url = contactURL(s)
    return url?.startsWith('http') ? [linkCaption(url, true).toLowerCase()] : []
  }))
  const artifact = /^[RÓ®☎✉✆•]$/u
  const noisy = text.includes('@') && parts.filter((p) => artifact.test(p)).length >= 2
  return [...new Set(parts.filter(p => (!noisy || !artifact.test(p)) &&
    (!profileLabel.test(p) || !labels.has(p.toLowerCase()))))]
}

export function contactURL(text: string) {
  if (/^\+?[\d (][\d ().-]{6,}$/.test(text)) return 'tel:' + text.replace(/[^\d+]/g, '')
  if (/^[^\s@]+@[^\s@]+\.[^\s]+$/.test(text)) return 'mailto:' + text
  if (!/^(?:https?:\/\/|www\.)/i.test(text) && /^(?:asp\.net|[\w.-]+\.(?:js|ts|jsx|tsx|py|mod|java|cs|rb|go|rs))$/i.test(text)) return
  if (/^(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}(?::\d{1,5})?(?:\/\S*)?$/i.test(text)) {
    const url = /^https?:/i.test(text) ? text : 'https://' + text
    if (safeLink(url)) return url
  }
}

export const profileLabel =
  /^(?:github|gitlab|linkedin|portfolio|website|leetcode|behance|dribbble|codechef|hackerrank|kaggle|twitter|web|blog)$/i

export function safeLink(s: string) {
  if (!/^https?:\/\//i.test(s) || s.length > 1200 || /[\s|]/.test(s)) return false
  try {
    const url = new URL(s)
    return !url.username && !url.password
  } catch {
    return false
  }
}

// Compare whole URL tokens. A printed project path is not evidence of a
// shorter profile address, and the path, query and fragment are case sensitive.
const urlTokens = (source: string) => source.split(/[\s|<>"']+/u)
const withoutSlash = (url: string) => url.replace(/\/$/, '')
const printedToken = (token: string) =>
  withoutSlash(token.replace(/^[([«]+/, '').replace(/[.,;)\]»]+$/, ''))

export function hasExactUrl(source: string, url: string) {
  const target = withoutSlash(url)
  return urlTokens(source).some((token) => token === url || printedToken(token) === target)
}

// Index once when checking many annotations. Keep literal tokens separate:
// a final parenthesis or period may be part of the URL itself.
export function indexPrintedUrls(source: string) {
  const raw = new Set(urlTokens(source))
  const printed = new Set(Array.from(raw, printedToken))
  return (url: string) => raw.has(url) || printed.has(withoutSlash(url))
}

const bareGithub = /^(?:www\.)?github\.com\/[^\s|<>()[\]"']+$/i
const inlineBareGithub = /(?<![\w.@/:?=&-])(?:www\.)?github\.com\/[^\s|<>()[\]"']+/gi

export function normalizeGithubUrl(value: string): string | undefined {
  const cleaned = value.trim().replace(/[.,;]+$/, '')
  if (!bareGithub.test(cleaned)) return undefined
  const url = 'https://' + cleaned
  if (url.length > 1200) return undefined
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    if (
      (host !== 'github.com' && host !== 'www.github.com') ||
      parsed.username ||
      parsed.password ||
      parsed.pathname === '/'
    )
      return undefined
    return 'https://github.com' + parsed.pathname + parsed.search + parsed.hash
  } catch {
    return undefined
  }
}

// The host is case-insensitive. Paths, queries and fragments can point to
// different documents even if they differ by just one capital letter.
export function linkKey(text: string) {
  const visible = text.replace(/^https?:\/\//i, '')
  const value = /[?#]/.test(visible) ? visible : visible.replace(/\/$/, '')
  return value.replace(/^[^/?#]+/, (host) => host.toLowerCase())
}

export function bareGithubUrls(text: string): string[] {
  const found: string[] = []
  const seen = new Set<string>()
  for (const match of text.matchAll(inlineBareGithub)) {
    const url = normalizeGithubUrl(match[0])
    if (!url) continue
    const key = linkKey(url)
    if (!seen.has(key)) {
      seen.add(key)
      found.push(url)
    }
  }
  return found
}

export function linkCaption(url: string, profile = false) {
  if (!URL.canParse(url)) return url
  const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  const names: Record<string, string> = {
    'github.com': 'GitHub',
    'gitlab.com': 'GitLab',
    'linkedin.com': 'LinkedIn',
    'leetcode.com': 'LeetCode',
    'youtu.be': 'YouTube',
    'youtube.com': 'YouTube',
    'figma.com': 'Figma',
    'behance.net': 'Behance',
    'dribbble.com': 'Dribbble',
    'drive.google.com': 'Drive',
    'docs.google.com': 'Docs',
    'doi.org': 'DOI',
    'arxiv.org': 'arXiv',
    'kaggle.com': 'Kaggle',
    'huggingface.co': 'Hugging Face',
    'scholar.google.com': 'Scholar',
    'orcid.org': 'ORCID',
    'bitbucket.org': 'Bitbucket',
  }
  if (Object.hasOwn(names, host)) return names[host]
  // A long deployment hostname is a poor caption. Use a recognizable
  // description only when the target actually contains it.
  if (!profile && (host.length > 24 || /\.(?:vercel\.app|netlify\.app|onrender\.com|pages\.dev)$/.test(host))) {
    const topic = (host + new URL(url).pathname).match(/\b(architecture|benchmarks?|docs|notes|slides|handbook|postmortems?|demo|repository|video|report|paper|portfolio)\b/i)?.[0]
    return topic ? topic[0].toUpperCase() + topic.slice(1).toLowerCase() : 'Website'
  }
  return profile ? url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '') : host
}
