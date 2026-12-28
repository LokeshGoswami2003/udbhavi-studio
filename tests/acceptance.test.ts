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
  assert.ok(requestsDesign('Make it look way better and cleaner'))
  assert.ok(requestsDesign('clean up the look'))
  assert.equal(requestsDesign('Make my summary sound cleaner and add Python'), false)
})

test('casual rough notes accept natural skill word forms and equivalent written counts in one call', async () => {
  const notes =
    'i am alex patel, looking for a customer success manager job. worked at Harborview Goods from 2021 to now as store manager. handled daily customer escalations and trained five new hires on the checkout and returns system. kept customer satisfaction at 94% on store surveys. before that i was shift lead at Pinecrest Market (2018-2021) where i scheduled 8 staff and cut weekly food waste by 15%. i know excel, google sheets, and our store pos system. alex.patel.demo@example.com | Austin, TX'
  const response = {
    text: 'Can you describe one customer escalation you handled and the outcome?',
    resume: {
      name: 'Alex Patel',
      role: 'Customer Success Manager',
      contact: 'alex.patel.demo@example.com | Austin, TX',
      summary:
        'Retail store manager pursuing customer success, maintaining 94% customer satisfaction and cutting weekly food waste by 15%.',
      experience: [
        {
          title: 'Store Manager',
          subtitle: 'Harborview Goods',
          dates: '2021–Present',
          details:
            'Handled daily customer escalations while maintaining 94% satisfaction on store surveys.\nTrained five new hires on checkout and returns system.',
        },
        {
          title: 'Shift Lead',
          subtitle: 'Pinecrest Market',
          dates: '2018–2021',
          details: 'Created staff schedules for an eight-person team.\nReduced weekly food waste by 15%.',
        },
      ],
      projects: [],
      education: [],
      skills:
        'Customer Operations: Customer escalations, customer satisfaction surveys, new-hire training\nTeam Operations: Staff scheduling\nTools: Excel, Google Sheets, store POS system',
      credentials: '',
    },
    design: {
      structure: { header: 'Open', sections: 'Stacked', entries: 'Inline' },
      order: ['experience', 'skills', 'summary'],
      typeface: 'Humanist',
      headings: 'Rule',
      alignment: 'Left',
      accent: 'Teal',
    },
  }
  let calls = 0
  const result = await draftResume(
    { mode: 'draft', text: notes, resume: blank(), composeLayout: true },
    () => calls++,
    async () => JSON.stringify(response),
  )
  assert.equal(calls, 1)
  assert.equal(sectionOrder(result.resume)[0], 'summary')
  assert.match(result.resume.skills, /new-hire training/i)
  assert.match(result.resume.skills, /Staff scheduling/i)
  assert.doesNotMatch(result.text, /Compare these figures|\(8\)|couldn’t verify/i)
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
  const paren = mapText('Maya Nair\nPROJECTS\nTicket Trend Notebook (2025)\nPython, SQL\n• Built a notebook.\nSurvey 2025\n• Analyzed responses.')
  assert.equal(paren.projects[0].title, 'Ticket Trend Notebook')
  assert.equal(paren.projects[0].dates, '2025')
  assert.equal(paren.projects[1].title, 'Survey 2025')
  assert.equal(paren.projects[1].dates, '')
})

test('draft skips unsupported headline words calmly and names what was left out', async () => {
  const notes = 'Alex Patel. alex@example.org. Looking for a customer success manager job. Store Manager at Harborview Goods (2021-2024). Handled daily customer escalations.'
  const response = {
    text: 'Which escalation stood out most?',
    resume: {
      name: 'Alex Patel',
      role: 'Customer Success Candidate',
      contact: 'alex@example.org',
      experience: [{ title: 'Store Manager', subtitle: 'Harborview Goods', dates: '2021-2024', details: 'Handled daily customer escalations.' }],
    },
  }
  const result = await draftResume(
    { mode: 'draft', text: notes, resume: blank() },
    () => {},
    async () => JSON.stringify(response),
  )
  assert.equal(result.resume.role, '')
  assert.match(result.text, /I skipped wording not in your notes: headline \(“candidate”\)\./i)
  assert.doesNotMatch(result.text, /couldn’t verify/i)
})

test('fresh-grad drafts preserve casual internships, CSV/CSVs skills and title-case lowercase names/titles', async () => {
  const priyaNotes =
    'hi im priya verma, graduating in 2026 with B.Sc. Computer Science from Pune University. built a campus events site using React and SQLite with 2 friends (github.com/priya-verma-demo/campus-events). did a 2 month summer internship at BrightLeaf Retail helping clean sales CSVs in Excel and Python. priya.verma.demo@example.com | Pune, India'
  const priyaRes = {
    text: 'Which part of the campus events site did you build?',
    resume: {
      name: 'priya verma',
      role: '',
      contact: 'priya.verma.demo@example.com | Pune, India',
      experience: [
        {
          title: 'summer intern',
          subtitle: 'BrightLeaf Retail',
          dates: '2 months',
          details: 'Helped clean sales CSVs using Excel and Python.',
        },
      ],
      projects: [
        {
          title: 'Campus Events Site',
          subtitle: 'React, SQLite',
          dates: '',
          details: 'Built a campus events site with two friends using React and SQLite.',
          link: 'https://github.com/priya-verma-demo/campus-events',
        },
      ],
      education: [{ title: 'B.Sc. Computer Science', subtitle: 'Pune University', dates: 'Expected 2026', details: '' }],
      skills: 'Tools: Excel, Python, CSV cleaning, React, SQLite',
    },
  }
  const result = await draftResume(
    { mode: 'draft', text: priyaNotes, resume: blank() },
    () => {},
    async () => JSON.stringify(priyaRes),
  )
  assert.equal(result.resume.name, 'Priya Verma')
  assert.equal(result.resume.experience.length, 1)
  assert.equal(result.resume.experience[0].title, 'Summer Intern')
  assert.match(result.resume.skills, /CSV cleaning/i)
  assert.doesNotMatch(result.text, /skipped wording/i)

  const alexLower = await draftResume(
    {
      mode: 'draft',
      text: 'i am alex patel, looking for a customer success manager job. worked at Harborview Goods as store manager.',
      resume: blank(),
    },
    () => {},
    async () =>
      JSON.stringify({
        text: 'What stood out most?',
        resume: {
          name: 'alex patel',
          role: 'customer success manager',
          experience: [{ title: 'store manager', subtitle: 'Harborview Goods', dates: '', details: 'Managed store.' }],
        },
      }),
  )
  assert.equal(alexLower.resume.name, 'Alex Patel')
  assert.equal(alexLower.resume.role, 'Customer Success Manager')
  assert.equal(alexLower.resume.experience[0].title, 'Store Manager')
})

test('unsupported tool refusals name the blocked tool instead of mentioning a requirement', async () => {
  const reply = await suggest(
    {
      ...sample,
      experience: [],
      projects: [{ title: 'Campus Events Site', subtitle: 'React, SQLite', dates: '', details: 'Built with React and SQLite.' }],
    },
    'Make my campus project sound punchier',
    [],
    () => {},
    async () =>
      JSON.stringify({
        text: 'Updated your project.',
        edits: [{ op: 'set', path: 'projects.0.details', value: 'Built with React, SQLite and Tableau.' }],
      }),
  )
  assert.doesNotMatch(reply.text, /that requirement/i)
  assert.match(reply.text, /tableau/i)
})
