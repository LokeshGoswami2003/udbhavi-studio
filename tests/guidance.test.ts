import test from 'node:test'
import assert from 'node:assert/strict'
import { questions } from '../shared/guide.ts'
import { applyChange, sample, blank, templates, type Resume } from '../shared/resume.ts'
import { designs, blocks, recommend } from '../shared/templates.ts'
import { compose } from '../server/pdf.ts'
import { suggest } from '../server/orchestrator.ts'
import { parseProposal } from '../server/assistant.ts'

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
})
test('formatting commands avoid model calls and use measured layout', async () => {
  const fail = () => {
    throw new Error('unexpected AI charge')
  }
  const long = { ...sample, experience: [...sample.experience, sample.experience[0]] }
  const report = await suggest(long, 'Check my layout', [], fail)
  assert.match(report.text, /2 pages/)
  assert.match(report.text, /last page/)
  const fit = await suggest(long, 'Fit my résumé on one page', [], fail)
  assert.equal(fit.impact?.from, 2)
  assert.equal(fit.impact?.to, 1)
  assert.deepEqual(applyChange(long, fit.change!).experience, long.experience)
  const already = await suggest(sample, 'Fit my résumé on one page', [], fail)
  assert.equal(already.change, undefined)
  for (const [cmd, field, value] of [
    ['Use the Campus template', 'template', 'Campus'],
    ['Move skills to the top', 'lead', 'skills'],
    ['Make headings blue', 'accent', 'Cobalt'],
    ['Use a serif font', 'typeface', 'Serif'],
  ]) {
    const reply = await suggest(sample, cmd, [], fail)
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
