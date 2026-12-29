import test from 'node:test'
import assert from 'node:assert/strict'
import { questions } from '../shared/guide.ts'
import { applyChange, sample, blank, templates, type Resume } from '../shared/resume.ts'
import { designs, blocks, recommend } from '../shared/templates.ts'
import { compose } from '../server/pdf.ts'
import { draftResume, suggest } from '../server/orchestrator.ts'
import { draftReview } from '../server/quality.ts'
import { parseProposal } from '../server/assistant.ts'
import { textTargets } from '../client/pdfText.ts'

test('PDF selections target unique lines, prefer exact matches and leave ambiguous text alone', () => {
  const find = textTargets({
    ...blank(),
    role: 'Designer',
    summary: 'Designer and engineer\n• Built reusable components\nSkills',
    skills: 'Figma\nFIGMA\nUI',
  })
  assert.deepEqual(find('designer'), { path: 'role', text: 'Designer', line: 0 })
  assert.deepEqual(find('reusable components'), {
    path: 'summary', text: 'Built reusable components', line: 1,
  })
  assert.equal(find('UI')?.path, 'skills')
  assert.equal(find('summary')?.heading, true)
  for (const text of ['figma', 'Skills', 'Design', 'summar', 'buil', '']) assert.equal(find(text), undefined)
})

test('all designs preserve document sections and link annotations', async () => {
  for (const template of templates) {
    assert.deepEqual([...designs[template].order].sort(), [...blocks].sort())
    const r = {
      ...sample,
      template,
      credentials: 'Course certificate',
      projects: [{ ...sample.projects[0], link: 'https://example.org/project' }],
    }
    const { layout, pdf } = await compose(r)
    assert.equal(layout.fill.length, layout.pages)
    assert.ok(pdf.includes('https://example.org/project'))
    assert.ok(pdf.includes('mailto:maya@example.com'))
  }
})
test('a draft can spell out the same count without spending another model call', async () => {
  const input = {
    mode: 'draft' as const,
    text: 'I trained 4 colleagues on Zendesk at Northlight as a Support Specialist.',
    resume: blank(),
  }
  const role = { title: 'Support Specialist', subtitle: 'Northlight', details: 'Trained four colleagues on Zendesk.' }
  let calls = 0
  const result = await draftResume(input, () => calls++, async () => JSON.stringify({
    text: 'What got easier for your colleagues?',
    resume: { experience: [role] },
  }))
  assert.equal(calls, 1)
  assert.equal(result.resume.experience[0].details, role.details)
  assert.equal(draftReview(input, result), '')
  for (const details of ['Trained colleagues.', 'Trained five colleagues.', 'Trained four customers.', 'Helped four colleagues.']) {
    const resume = { ...result.resume, experience: [{ ...role, dates: '', details }] }
    assert.match(draftReview(input, { ...result, resume }), /figures.*\(4\)/)
  }
})

test('guided answers preserve existing fields and adapt to career stage', () => {
  const start: Resume = { ...blank(), earlyCareer: true, template: 'Campus' }
  const withName = questions(start)[0].save({ name: 'Example' })
  assert.equal(withName.name, 'Example')
  assert.equal(questions(withName)[0].id, 'role')
  assert.ok(!questions(withName).some((q) => q.id === 'experience0'))
  const missing = { ...sample, experience: [{ ...sample.experience[0], dates: '' }] }
  const q = questions(missing).find((q) => q.id === 'experience0')!
  assert.deepEqual(
    q.fields.map((f) => f.key),
    ['dates'],
  )
  assert.deepEqual(q.save({ dates: '2022 – Present' }).experience[0], sample.experience[0])
  assert.equal(recommend('Graphic Designer'), 'Studio')
  assert.equal(recommend('Registered nurse'), 'Care')
  assert.equal(recommend('Software Developer', true), 'Launch')
  for (const role of ['Junior developer', 'Junior Data Analyst', 'Entry-level engineer', 'Trainee']) {
    const start = { ...blank(), role, name: 'Taylor', contact: 't@example.org' }
    assert.equal(questions(start)[0].id, 'education0', role)
    assert.equal(questions({ ...start, earlyCareer: false })[0].id, 'experience0')
    const partial = questions(start)
      .find((q) => q.id === 'projects0')!
      .save({ title: 'Campus project' })
    assert.deepEqual(
      questions(partial)
        .find((q) => q.id === 'projects0')
        ?.fields.map((field) => field.key),
      ['details'],
    )
    assert.equal(
      questions(partial).some((q) => q.id === 'experience0'),
      false,
    )
  }
})
test('formatting commands avoid model calls and use measured layout', async () => {
  const long = { ...sample, experience: Array(14).fill(sample.experience[0]) }
  const report = await suggest(long, 'Check my layout', [])
  assert.match(report.text, /2 pages/)
  assert.match(report.text, /\d+ lines/)
  const fit = await suggest(long, 'Use compact spacing', [])
  assert.equal(fit.impact?.from, 2)
  assert.equal(fit.impact?.to, 2)
  assert.deepEqual(applyChange(long, fit.change!).experience, long.experience)
  const auto = { ...sample, experience: [...sample.experience, sample.experience[0]] }
  const already = await suggest(auto, 'Fit my résumé on one page', [])
  assert.equal(already.change, undefined)
  for (const [cmd, field, value] of [
    ['Use the Campus template', 'template', 'Campus'],
    ['Move skills to the top', 'lead', 'skills'],
    ['Make headings blue', 'accent', 'Cobalt'],
    ['Use a serif font', 'typeface', 'Serif'],
  ]) {
    const reply = await suggest(sample, cmd, [])
    assert.deepEqual(reply.change, { field, value })
  }
})
test('model can propose style or project edits and cannot set unknown styles or make up a figure', () => {
  const proposal = (field: string, value: string, r: Resume = sample) =>
    parseProposal(JSON.stringify({ text: 'Consider', change: { field, value, index: 0 } }), r)
  assert.throws(() => proposal('accent', 'not-a-color'))
  assert.throws(() => proposal('lead', 'missing'))
  assert.throws(() => proposal('compact', 'yes'))
  assert.equal(
    proposal('projectDetails', 'Maintained accessible design patterns').change?.field,
    'projectDetails',
  )
  assert.equal(
    proposal('summary', 'Designed for 900 teams', { ...sample, summary: '' }).change,
    undefined,
  )
  assert.equal(proposal('summary', 'New designer', blank()).change, undefined)
  assert.equal(
    proposal('summary', 'Experienced product designer', { ...sample, summary: '' }).change?.field,
    'summary',
  )
})
