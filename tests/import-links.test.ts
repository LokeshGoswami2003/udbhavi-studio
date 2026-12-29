import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pdfDocumentLines } from '../client/importLines.ts'
import { mapRows } from '../client/importText.ts'
import { collectLinks } from '../client/io.ts'
import { compileDraft, RevisionNeeded } from '../server/agent.ts'
import { draftPrompt } from '../server/assistant.ts'
import { draftResume } from '../server/orchestrator.ts'
import { compose } from '../server/pdf.ts'
import { blank } from '../shared/resume.ts'

test('large imports prioritize hidden annotation targets while preserving order and exact URLs', () => {
  const printed = Array.from({ length: 42 }, (_, i) => 'https://example.org/Project-' + i)
  printed[0] += '(draft)'
  printed[1] += '?ref=CV#Top'
  const hidden = [printed[1].toLowerCase(), printed[2] + '/details', 'https://example.org/profile']
  const text = [printed[0], '(' + printed[1] + ').', ...printed.slice(2).map(url => url + '/')].join(' | ')
  const links = [...printed, ...hidden, hidden[0]]
  assert.deepEqual(collectLinks(text, links), [...hidden, ...printed.slice(0, 37)])
  assert.deepEqual(collectLinks('', links), printed.slice(0, 40))
  assert.deepEqual(collectLinks(text, links.slice(0, 40)), printed.slice(0, 40))
})

async function extractPdf(data: Uint8Array) {
  const task = getDocument({ data, verbosity: 0 })
  try {
    const { lines, links } = await pdfDocumentLines(await task.promise)
    const text = lines.map((line) => line.text).join('\n')
    return { mode: 'import' as const, text, links: collectLinks(text, links), resume: mapRows(lines) }
  } finally {
    await task.destroy()
  }
}

test('organizing a PDF accepts a linked GitHub header without borrowing the project link', async () => {
  const profile = 'https://github.com/Maya-Demo'
  const repo = profile + '/ticket-trends'
  const { pdf } = await compose({
    ...blank(),
    name: 'Maya Nair',
    role: 'Support Analyst',
    contact: 'maya@example.org | ' + profile,
    linkStyle: 'Labels',
    projects: [
      {
        title: 'Ticket trends',
        dates: '2025',
        subtitle: 'SQL',
        details: 'Tracked tickets.',
        link: repo,
      },
    ],
  })
  const input = await extractPdf(new Uint8Array(pdf))
  const { text, links, resume } = input
  assert.match(text, /GitHub/)
  assert.ok(!text.includes(profile))
  assert.ok(links.includes(profile) && links.includes(repo))
  const response = (link: string, name = 'Maya Nair') =>
    JSON.stringify({
      text: 'What did you learn from the ticket trends?',
      resume: { name, contact: 'maya@example.org | ' + link, projects: resume.projects },
    })
  let calls = 0
  const draft = await draftResume(
    input,
    () => calls++,
    async ({ context }) => {
      assert.deepEqual(context.profileLinks, [profile])
      return response(profile)
    },
  )
  assert.equal(calls, 1)
  assert.equal(draft.resume.contact, 'maya@example.org | ' + profile)
  assert.equal(draft.resume.projects[0].link, repo)
  // A printed repository path must not validate a shortened or recased profile.
  const printed = { ...input, text: text + '\n' + repo }
  for (const invalid of [
    repo,
    profile.toLowerCase(),
    profile.slice(0, -1),
    'Maya-Demo',
    'other@example.org',
  ])
    assert.throws(() => compileDraft(response(invalid), printed), RevisionNeeded, invalid)
  assert.throws(() => compileDraft(response(profile, 'Maya-Demo'), printed), RevisionNeeded)
  for (const url of ['javascript:alert(1)', 'https://user:pass@example.org/'])
    assert.throws(() => compileDraft(response(url), { ...input, links: [url] }), RevisionNeeded)

  const misplaced = JSON.stringify({
    text: 'Check your links.',
    resume: { contact: 'maya@example.org', projects: [{ ...resume.projects[0], link: profile }] },
  })
  const repaired = compileDraft(misplaced, input).resume
  assert.equal(repaired.contact, draft.resume.contact)
  assert.equal(repaired.projects[0].link, repo)
  assert.equal(repaired.projects[0].extraLinks, undefined)
  assert.equal(compileDraft(response('GitHub'), input).resume.contact, draft.resume.contact)
  const roundTrip = await extractPdf(new Uint8Array((await compose(repaired)).pdf))
  assert.equal(roundTrip.resume.contact, draft.resume.contact)
  assert.equal(roundTrip.resume.projects[0].link, repo)
})

test('profile annotations survive missing labels and stay separate from references', () => {
  const linkedin = 'https://www.linkedin.com/in/Taylor-Example'
  const portfolio = 'https://taylor.example.org/Work?ref=CV#Top'
  const certificate = 'https://example.org/verify'
  const demo = 'https://example.org/Demo'
  const contact = ['taylor@example.org', linkedin, portfolio].join(' | ')
  const input = {
    mode: 'import' as const,
    resume: {
      ...blank(),
      contact,
      credentials: 'SQL certificate',
      credentialLinks: [{ text: 'SQL certificate', url: certificate }],
      projects: [{ title: 'Analyst', subtitle: '', dates: '', details: '', extraLinks: [demo] }],
    },
    links: [demo, portfolio, certificate, linkedin],
    text: 'Taylor Example\ntaylor@example.org | LinkedIn | Portfolio\nAnalyst\nSQL certificate',
  }
  const prompt = draftPrompt({
    ...input,
    resume: {
      ...input.resume,
      contact: contact + ' | https://private.example.org | private@example.org',
    },
  })
  assert.deepEqual(prompt.context.profileLinks, [linkedin, portfolio])
  assert.doesNotMatch(JSON.stringify(prompt.context), /private/)
  const response = (details: string) =>
    JSON.stringify({ text: 'Check your details.', resume: { contact: details } })
  for (const details of [contact, 'taylor@example.org', 'taylor@example.org | LinkedIn | Portfolio']) {
    const result = compileDraft(response(details), input)
    assert.equal(result.resume.contact, contact)
    assert.ok(!result.checks?.some((note) => note.includes('links')))
  }
  for (const invalid of [demo, certificate, portfolio.toLowerCase(), portfolio.split('?')[0]])
    assert.throws(() => compileDraft(response(invalid), input), RevisionNeeded)
  assert.throws(() => compileDraft(response(contact), { ...input, mode: 'draft' }), RevisionNeeded)
  const wrongCertificate = JSON.stringify({
    text: 'Check your details.',
    resume: {
      credentials: 'SQL certificate',
      credentialLinks: [{ text: 'SQL certificate', url: portfolio }],
    },
  })
  const repaired = compileDraft(wrongCertificate, {
    ...input,
    resume: { ...input.resume, credentialLinks: [] },
  })
  assert.deepEqual(repaired.resume.credentialLinks, [])
  assert.equal(repaired.resume.contact, contact)
})

test('a linked Word project keeps a separate year and a stable title for matching', () => {
  const link = 'https://github.com/taylor/ticket-trends'
  const { projects } = mapRows([
    { text: 'Taylor Example' },
    { text: 'PROJECTS' },
    { text: 'Ticket Trend Notebook  ·  2025' },
    { text: 'SQL · Python' },
    { text: 'GitHub', links: [link] },
    { text: '• Analyzed tickets from 2024' },
  ])
  assert.deepEqual(projects, [
    {
      title: 'Ticket Trend Notebook',
      dates: '2025',
      subtitle: 'SQL · Python',
      link,
      details: 'Analyzed tickets from 2024',
    },
  ])
})

test('a longer project address never hides an unassigned profile link', () => {
  const profile = 'https://github.com/taylor'
  const link = profile + '/catalogue'
  const result = compileDraft(
    JSON.stringify({
      text: 'Check your details.',
      resume: { projects: [{ title: 'Catalogue', link }] },
    }),
    {
      mode: 'import',
      resume: blank(),
      text: 'Taylor Example\nGitHub\nCatalogue',
      links: [link, profile],
    },
  )
  assert.equal(result.resume.contact, '')
  assert.ok(result.checks?.some((note) => note.includes('links')))
})
