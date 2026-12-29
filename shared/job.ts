export function jobTitle(posting: string) {
  const first = posting.trim().replace(/^(?:job (?:posting|description)|jd)\s*:\s*/i, '')
    .split(/\r?\n|[.!?]\s/)[0].replace(/[.!?]+$/, '').trim()
  const at = first.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i)
  return (at ? at[2] + ' · ' + at[1] : first || 'Job copy').slice(0, 72)
}

export function isPostingOnly(text: string) {
  return /^(?:(?:job (?:description|posting|requirements)|jd|about the (?:job|role)|responsibilities|required qualifications)\s*[:\n]|(?:we['’]re|we are) (?:hiring|looking for|seeking)\b)/i.test(text.trim()) ||
    /^[^\n]{1,100}\n\s*(?:about the (?:role|job)|(?:key )?responsibilities|requirements|we['’]re hiring|we are hiring)\b/i.test(text.trim())
}
