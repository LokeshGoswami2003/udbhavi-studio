// Some PDF icon fonts extract as ordinary letters. Only discard standalone
// artifacts when several occur alongside recognizable contact information.
export function contactItems(text: string) {
  const parts = text
    .replace(/[\ue000-\uf8ff\ufffd\u0000-\u001f]/g, ' | ')
    .split(/[|•·]/)
    .map((s) => s.trim().replace(/^(?:[◆✉☎✆]|📍|📞|🔗|📧)\ufe0f?\s*/u, ''))
    .filter(Boolean)
  const artifact = /^[RÓ®☎✉✆•]$/u
  const noisy = text.includes('@') && parts.filter((p) => artifact.test(p)).length >= 2
  return parts.filter((p) => !noisy || !artifact.test(p))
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
export function hasExactUrl(source: string, url: string) {
  const target = url.replace(/\/$/, '')
  return source.split(/[\s|<>"']+/u).some(
    (token) =>
      token === url ||
      token
        .replace(/^[([«]+/, '')
        .replace(/[.,;)\]»]+$/, '')
        .replace(/\/$/, '') === target,
  )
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
