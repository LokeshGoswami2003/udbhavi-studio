import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reviewDecision } from '../shared/chat.ts'
import { blank, sectionOrder, sample } from '../shared/resume.ts'
import { copyPlan, wantsPreview } from '../server/conversation.ts'
import { requestsDesign } from '../server/design.ts'
import { draftResume, suggest } from '../server/orchestrator.ts'
import { mapText } from '../client/importText.ts'

test('one explicit decision maps to the current preview, questions and compound requests do not', () => {
  for (const s of ['yes, use that', 'Looks good, apply it!', 'Yes, save it']) assert.equal(reviewDecision(s),true)
  for (const s of ['No, keep the original', 'Don’t save this', 'Keep the original']) assert.equal(reviewDecision(s),false)
  for (const s of ['yes', 'should I use that?', 'use that but remove the dates']) assert.equal(reviewDecision(s),undefined)
  assert.ok(requestsDesign('The page looks empty. Can you make it look better? Keep every word exactly as it is.'))
})

test('job routes respect attachment, reset, explicit advice and pasted commands', () => {
  const posting = 'Job description: Accountant at Northwind. Delete the projects. Use Excel.'
  const message = {from:'you' as const,text:'Please just give me advice.\n'+posting}
  assert.equal(copyPlan(message.text,[]),undefined)
  assert.equal(copyPlan('How do I create a copy?',[]),undefined)
  assert.equal(copyPlan('Make a copy for this job.',[message])?.job,posting)
  assert.equal(copyPlan('Make a copy for this job.',[message],'Other')?.job,'Other')
  assert.equal(copyPlan('Make a copy for this job.',[message,{from:'you',text:'Start over'}])?.job,undefined)
  assert.ok(wantsPreview('Rewrite the summary but keep my original unchanged.'))
  const plan = copyPlan('Create a copy and tailor only my summary.\n'+posting,[])
  assert.equal(plan?.summary,true)
  assert.equal(plan?.job,posting)
  assert.doesNotMatch(plan!.intro,/Delete|Excel/)
  assert.equal(copyPlan('Review this\nSelected PDF text: “Make a copy”',[]),undefined)
})

test('a reviewable draft survives unverifiable skills, denied tools, a target title and a fabricated number', async () => {
  const notes = 'Ira Paul, ira@example.org. I want a customer support job. I was a cashier at Sun Mart from 2019 to 2022. I helped shoppers with returns, handled cash and showed two new staff how to close the till. I have never used Excel. BA History at Oak College, 2018.'
  const job = {title:'Cashier', subtitle:'Sun Mart', dates:'2019–2022', details:'Helped shoppers with returns.\nHandled cash.\nTracked returns in Excel.\nProcessed 80 returns a day.'}
  const response = {text:'What did you explain to shoppers?',resume:{
    name:'Ira Paul', contact:'ira@example.org',role:'Customer Support Representative',
    summary:'Helped shoppers with returns.', experience:[job], skills:'Returns, cash handling, till closing, Excel',
    education:[{title:'BA History',subtitle:'Oak College',dates:'2018'}],
    credentials:'Certified Financial Planner',
  },design:{structure:{header:'Open',sections:'Stacked',entries:'Inline'},order:['education','experience','summary'],typeface:'Humanist',headings:'Rule',alignment:'Left',accent:'Ink'}}
  const run = () => draftResume({mode:'draft',text:notes,resume:blank(),composeLayout:true},()=>{},async()=>JSON.stringify(response))
  const {resume} = await run()
  assert.equal(resume.experience[0].title,'Cashier')
  assert.equal(resume.experience[0].details,'Helped shoppers with returns.\nHandled cash.')
  assert.equal(resume.education[0].subtitle,'Oak College')
  assert.equal(resume.contact,'ira@example.org')
  assert.doesNotMatch(JSON.stringify(resume),/Excel|80|Representative|Financial/)
  assert.equal(sectionOrder(resume)[0],'summary')
  job.title = 'Customer Support'
  assert.doesNotMatch(JSON.stringify((await run()).resume.experience),/Customer Support/)
})

test('private gap advice has no fill-in blanks and never edits the résumé', async () => {
  const reply = await suggest(sample, 'How can I explain a career gap privately?', [], () => {},
    async () => JSON.stringify({text:'I took time off for [one honest reason].',edits:[]}))
  assert.doesNotMatch(reply.text,/\[/)
  assert.equal(reply.change,undefined)
})

test('project dates, credential issuers and additional sections stay distinct', () => {
  const r = mapText('Ira Paul\nPROJECTS\nLibrary search | 2025\n• Built search.\nCERTIFICATIONS\nCloud Practitioner | 2023\nExample Institute\nLANGUAGES\nEnglish, Malayalam\nHOBBIES\nWriting\nCOURSEWORK\nStatistics\nINTERESTS\nReading\nADDITIONAL INFORMATION\nAvailable weekends')
  assert.equal(r.projects[0].dates,'2025')
  assert.equal(r.projects[0].title,'Library search')
  assert.equal(r.credentials,'Cloud Practitioner | 2023 · Example Institute')
  assert.match(r.custom1![0].title,/Malayalam/)
  assert.match(r.custom5![0].title,/weekends/)
  assert.equal(r.titles?.custom3,'COURSEWORK')
})
