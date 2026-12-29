// Explicit, paid integration check. No server database or real applicant data.
import assert from 'node:assert/strict'
import { applyChange, blank } from '../shared/resume.ts'
import { draftResume, suggest } from '../server/orchestrator.ts'

if (!process.argv.includes('--live') || process.env.ENABLE_BEDROCK !== 'true') {
  throw Error('Set ENABLE_BEDROCK=true and pass --live to run this paid Bedrock smoke test.')
}
let calls = 0
const charge = () => {
  if (++calls > 8) throw Error('Smoke test exceeded its provider budget.')
}
const controls = {allowImages:false}
const notes = 'I am Ira Paul. Worked as a cashier at Sun Mart from 2019 to 2022. Helped shoppers with returns and refunds by checking receipts, handled cash and showed two new staff how to close the till. I speak English and Malayalam. Took time off to care for family. Please leave family stuff off my resume. I have never used Excel or Zendesk.'
const draft = await draftResume({mode:'draft',text:notes,resume:blank(),composeLayout:true},charge,undefined,controls)
assert.match(JSON.stringify(draft.resume), /Sun Mart/i)
assert.doesNotMatch(JSON.stringify(draft.resume), /family|Excel|Zendesk/i)
console.log('Draft verified', calls)
const skills = await suggest(draft.resume, 'The skills sound repetitive. Show me a cleaner skills section, keep the languages, and wait for my approval before saving.', [],charge,undefined,controls)
assert.ok(skills.reviewOnly && skills.change, skills.text)
const revised = applyChange(draft.resume,skills.change)
assert.match(JSON.stringify(revised),/Malayalam/i)
assert.doesNotMatch(JSON.stringify(revised),/family|Excel|Zendesk/i)
console.log('Skills preview verified', calls)
const jobDescription = 'Job description: Support Associate at Mango River. We are hiring a support associate to manage returns and refunds and answer 40 calls a day. Requirements: 3 years of support experience, Zendesk, Excel and spoken Hindi. Apply by 30 January.'
const reply = await suggest(blank(), "I'm Ari Das, ari.das@example.org, Kochi. No paid support work. I volunteered at Oak Library in 2025, answered visitors' questions about borrowed books and checked returns in a paper register. I speak Hindi and English, but I've never used Excel or Zendesk. Please add just my real details.", [],charge,undefined,{...controls,jobDescription,reviewFirst:true})
assert.ok(reply.reviewOnly && reply.change, reply.text)
const ari = JSON.stringify(applyChange(blank(),reply.change))
assert.match(ari,/Hindi/i)
assert.match(ari,/English/i)
assert.doesNotMatch(ari,/Excel|Zendesk|40 calls|30 January|3 years/i)
console.log('Job-specific introduction verified', calls, ari.includes('Oak Library') ? 'with experience' : 'partial preview')
