import {
  activeCoaching,
  pendingCoachIndex,
  dutyOpening,
  genericOpening,
  type Coaching,
  type CoachStep,
  type CoachTarget,
  type Work,
} from '../shared/coaching.ts'
import { noNumbers, resetsChat } from './conversation.ts'
import { earlyCareer } from '../shared/guide.ts'
import {
  emptyEntry,
  sectionName,
  schema,
  type Entry,
  type Resume,
  type Reply,
  type Message,
} from '../shared/resume.ts'
import { skillGroups } from './typography.ts'
import { documentChange } from './agent.ts'

const workSections: Work[] = ['experience', 'projects']
const key = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}+#%]/gu, '')
const clip = (v: string, max = 96) =>
  v.length > max ? v.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : v
const clean = (s: string) => s.trim().replace(/^[•●▪◦\-–]\s+/, '')
const entries = (r: Resume) =>
  workSections.flatMap((section) => r[section].map((item, index) => ({ item, section, index })))
function entryLabel(e: Entry, section: Work, index: number) {
  const title = e.title || (section === 'projects' ? 'Project ' : 'Role ') + (index + 1)
  return clip([title, section === 'experience' ? e.subtitle : ''].filter(Boolean).join(' · '), 78)
}

function field(
  field: Extract<CoachTarget, { kind: 'field' }>['field'],
  label: string,
  question: string,
  why: string,
  hint: string,
  example: string,
): CoachStep {
  return { id: field, target: { kind: 'field', field }, label, question, why, hint, example }
}

function entryStep(
  r: Resume,
  section: Work | 'education',
  index: number,
  part: 'title' | 'subtitle' | 'dates' | 'link',
): CoachStep {
  const project = section === 'projects',
    education = section === 'education'
  const item = r[section][index] ?? emptyEntry()
  const label = clip(
    [item.title, section === 'experience' ? item.subtitle : ''].filter(Boolean).join(' · ') ||
      sectionName(r, section),
  )
  const target: CoachTarget = { kind: 'entry', section, index, field: part }
  const id = section + index + '.' + part
  const step = (question: string, why: string, hint: string, example: string): CoachStep => ({
    id,
    label,
    target,
    question,
    why,
    hint,
    example,
  })
  if (part === 'dates')
    return step(
      education ? 'When did you finish or expect to graduate?' : 'When did you work here?',
      'A year is fine if you don’t remember the month.',
      education ? 'Year or expected graduation' : 'Start and end dates',
      education ? 'Expected May 2027' : 'Apr 2023 – Aug 2025',
    )
  if (part === 'subtitle')
    return step(
      education
        ? 'Where did you study?'
        : project
          ? 'Which tools or methods did you use?'
          : 'Which organization was this with?',
      project
        ? 'Choose the two or three that mattered to the work. The project title can stay short.'
        : 'Just the name is fine.',
      project ? 'Tools or methods' : 'Organization or institution',
      education ? 'Western University' : project ? 'Python · SQLite · FastAPI' : 'Northwind, Pune',
    )
  if (part === 'link')
    return step(
      'Is there a public example of this work?',
      'A demo or portfolio link can help. Feel free to skip this if the work is private.',
      'Paste a public https:// link',
      'https://example.org/work',
    )
  if (education)
    return step(
      'Which degree or training is most relevant?',
      'You can include the school and year in the same sentence.',
      'Your degree or training',
      'BSc Computer Science from Western University in 2026',
    )
  if (project)
    return step(
      'What’s one project you’d like to show an employer?',
      'A class assignment, personal project or volunteer effort counts.',
      'Tell me what you built',
      'I built a campus bus tracker using Node.js and SQLite',
    )
  return step(
    'What was your most recent role?',
    'You can include an internship or volunteer role. Add the employer and dates if you remember them.',
    'Tell me where you worked',
    'I was a support analyst at Northwind from 2023 to 2025',
  )
}

function evidenceStep(
  item: Entry,
  section: Work,
  index: number,
  line: number | undefined,
  issue: Extract<CoachTarget, { kind: 'bullet' }>['issue'],
  noMetrics: boolean,
): CoachStep {
  const original = line === undefined ? '' : clean(item.details.split('\n')[line] ?? '')
  const label = entryLabel(item, section, index)
  const id = section + index + '.' + issue + (line === undefined ? '' : '.' + line)
  const target: CoachTarget = { kind: 'bullet', section, index, line, issue }
  const step = (question: string, why: string, hint: string, example: string): CoachStep => ({
    id,
    target,
    label,
    question,
    why,
    hint,
    example,
    quote: original
      ? clip(original, 220)
      : item.details.trim()
        ? clip(clean(item.details.split('\n').find((line) => line.trim())!), 220)
        : undefined,
  })
  if (issue === 'duplicate')
    return step(
      'What did you do here that was different?',
      'This point appears twice. Keep the result where you earned it, then replace this copy or leave it out.',
      'A different contribution',
      'Documented the handoff so the next shift could resolve open tickets.',
    )
  if (issue === 'length')
    return step(
      'What’s the one thing you’d like someone to remember here?',
      'There’s a lot in this line. Let’s bring the main point forward.',
      'A shorter version in your own words',
      'Replaced a manual handoff with a shared queue so dispatchers could see unassigned trips.',
    )
  const domain = item.title + ' ' + item.subtitle + ' ' + (original || item.details)
  const [prompt, example] = /nurs|patient|hospital|clinical|ward\b/i.test(domain)
    ? [
        'What did you change in a handoff or care routine?',
        'Introduced a handoff checklist so the next shift could see which checks were pending.',
      ]
    : /customer (?:support|service|care)|help ?desk|support (?:agent|associate|specialist)/i.test(domain)
      ? [
          'What’s a customer problem you helped resolve?',
          'Wrote a guide that helped new agents handle account recovery requests.',
        ]
      : /financ|account|ledger|invoice|audit|budget|freight/i.test(domain)
        ? [
            'What did you spot or help someone decide?',
            'Matched carrier invoices to dispatch records and flagged duplicate charges for review.',
          ]
        : /design|brand|ux\b|figma|researcher/i.test(domain)
          ? [
              'What did you change after watching people use your design?',
              'Moved the delivery estimate above checkout after shoppers missed it in the order summary.',
            ]
          : /data analyst|business analyst|reports?\b|dashboard|tableau|power bi/i.test(domain)
            ? [
                'What could someone decide after looking at your work?',
                'Compared weekly order data so the team could spot delays by region.',
              ]
            : /api\b|software|engineer|react|node\.?js|developer|backend|code|server|app\b|data\b|web\b|python/i.test(
                  domain,
                )
              ? [
                  'Which part did you build yourself?',
                  'Added a retry queue for failed imports and tested it by disconnecting the worker mid-run.',
                ]
              : [
                  'What’s one thing you did that made someone’s work easier?',
                  'Combined shift notes into one handoff sheet so the morning team could find open issues.',
                ]
  const why =
    issue === 'action'
      ? 'I can see what you were responsible for. Let’s show how you did it.'
      : item.details.trim()
        ? 'One specific example could help a reader picture your work.'
        : 'If this was a team effort, we can focus on your part.'
  const safety = /nurs|patient|hospital|clinical|ward\b/i.test(domain)
    ? ' Leave out patient identifiers.'
    : ''
  return step(
    noMetrics ? 'What’s one problem you helped solve?' : prompt,
    why + safety,
    'Rough notes are fine',
    example,
  )
}

type Topic = 'review' | 'prune' | 'evidence' | 'summary' | 'skills' | 'project' | 'experience' | 'build'
function topics(request: string): Topic | undefined {
  const q = request
    .toLowerCase()
    .replace(/résumé/g, 'resume')
    .replace(/^(?:hi|hello|hey)[,! ]+/, '')
    .replace(/[.!?]+$/, '')
    .replace(/^(?:please |can you |could you )+/, '')
    .trim()
  if (!q || q.length > 380 || q.includes('selected pdf text:')) return
  const jump = q.match(/^(?:skip|jump|switch|move on|go|go back) to (?:the |my )?(summary|skills|experience|projects?)(?: section)?$/)
  if (jump) return jump[1].startsWith('project') ? 'project' : jump[1] as Topic
  if (/^(?:start|build|create) (?:my |a )?resume (?:in|with|through) chat$/.test(q)) return 'build'
  const advice =
    /^(?:what|how|why|should|do i|is |are |which|can i|any |give |tell |could i|review|check|critique|coach|help|suggest|guide|feedback|tips|audit)/.test(
      q,
    )
  if (
    /^(?:(?:help me )?(?:improve|polish|strengthen|fix|build|write|create|work on|help me with)|make) (?:my |a |this |the )?(?:resume|cv)(?: (?:better|stronger|stand out|from scratch))?(?: please)?$/.test(
      q,
    )
  )
    return 'review'
  if (
    /^(?:help me )?(?:improve|work on|help me with|strengthen) (?:my |the )?(summary|skills|projects?|experience)(?: section)?$/.test(
      q,
    )
  )
    return q.includes('project')
      ? 'project'
      : q.includes('skills')
        ? 'skills'
        : q.includes('summary')
          ? 'summary'
          : 'experience'
  if (!advice) return
  if (
    /\b(?:leave out|omit|cut|remove|exclude|unnecessary|irrelevant|hobbies|personal details|references|high school|trim)\b/.test(
      q,
    ) &&
    !/^(?:help me|can you) (?:remove|cut|trim)\b/.test(q)
  )
    return 'prune'
  if (
    /\b(?:layout|formatting|spacing|margins|page count|pages?|template|font|headers?|headings|colou?rs?)\b/.test(
      q,
    )
  )
    return
  if (
    /\b(?:summary|objective|profile)\b/.test(q) &&
    /^(?:should|do i|what|how|is |review|critique|give )/.test(q)
  )
    return 'summary'
  if (/\bskills?\b/.test(q) && /^(?:should|what|how|review|critique|give )/.test(q)) return 'skills'
  if (/\bprojects?\b/.test(q)) return 'project'
  if (
    /\b(?:job|experience|role|internship|work history)\b/.test(q) &&
    /^(?:should|what|how|review|critique|give )/.test(q)
  )
    return 'experience'
  if (
    /\b(?:metrics|achievements?|impact|outcomes?|quantify|bullet[s]?)\b/.test(q) &&
    !/\b(?:rewrite|shorten|replace|add|move)\b/.test(q)
  )
    return 'evidence'
  if (
    /^(?:review|critique|audit|check) (?:this|it|my resume|the resume|my cv|my draft)|^what(?:'s| is|’s) missing|^what (?:info|details|fields) (?:are|is) missing|^what (?:else )?(?:should|can|could|do) i (?:add|improve|include|change|put|fix|do)|^how (?:do|can|could|should) i (?:improve|make|write|build|start)|^(?:guide|coach) me\b|^(?:help me )?(?:fill (?:in )?the gaps|improve my resume|build my resume|write my resume|create my resume)|\b(?:feedback|suggestions|advice|resume tips)\b/.test(
      q,
    )
  )
    return 'review'
}

function plan(r: Resume, state: Coaching, topic: Topic, request: string, skipped: string[]) {
  const tasks: CoachStep[] = []
  const add = (s: CoachStep, group = s.id) => {
    if (!skipped.includes(group) && !state.handled.includes(s.id)) tasks.push(s)
  }
  const early = earlyCareer(r)
  const jobs = entries(r)
  const draft = jobs.length === 0
  const title = field(
    'role',
    'Target role',
    'Which role are you applying for?',
    'Let’s start with the job you want so we can choose what to highlight.',
    'Target job title',
    'Junior backend developer',
  )
  const name = field(
    'name',
    'Header',
    'What name would you like at the top?',
    'Use whichever name you go by professionally.',
    'Full name',
    'Alex Rivera',
  )
  const contact = field(
    'contact',
    'Contact',
    'How can a recruiter reach you?',
    'A professional email is enough. Leave off your street address, ID numbers and personal details.',
    'Your email or public profile',
    'alex@example.org | Pune',
  )
  const skills = field(
    'skills',
    sectionName(r, 'skills'),
    'Which skills do you use most often?',
    'Start with a few tools or skills you’d be comfortable discussing in an interview.',
    'A short list is fine',
    'Languages: Python, SQL\nTools: Git, Docker',
  )
  const summary = field(
    'summary',
    sectionName(r, 'summary'),
    'What’s one piece of work you’d like to be known for?',
    'A summary is optional. I’d use it if it adds something your job title doesn’t say.',
    'Tell me about your strongest work',
    'Operations analyst who built a dispatch dashboard used by the weekend support team.',
  )
  if (r.summary) summary.quote = clip(r.summary, 190)
  const weakSummary = genericOpening.test(r.summary) || r.summary.trim().split(/\s+/).length > 45
  const flatSkills = skillGroups(r.skills).length === 1 && r.skills.split(/[,;·|]/).length >= 9
  if (topic === 'summary' || (topic === 'prune' && weakSummary)) add(summary)
  if (topic === 'skills') add(skills)
  if (draft && topic !== 'project' && topic !== 'experience') {
    if (!r.role.trim()) add(title)
    if (!r.name.trim()) add(name)
  }

  // Rank evidence in its own entry. Distinguish identical titles using the
  // company, and never ask a graduate for a job just to fill a blank section.
  const seen = new Set<string>()
  const evidence: { score: number; step: CoachStep; group: string }[] = []
  const words = request.toLowerCase()
  for (const { item, section, index } of jobs) {
    const group = section + index
    if (skipped.includes(group)) continue
    const preferred =
      (topic === 'project' && section === 'projects') ||
      (topic === 'experience' && section === 'experience')
    const named = [item.title, item.subtitle].some(
      (s) => s.length > 3 && words.includes(s.toLowerCase()),
    )
    const score = (named ? 100 : 0) + (preferred ? 50 : 0)
    if (!item.title) add(entryStep(r, section, index, 'title'), group)
    const lines = item.details.split('\n').map(clean)
    const flag = (
      issue: Extract<CoachTarget, { kind: 'bullet' }>['issue'],
      weight: number,
      line?: number,
    ) => {
      const step = evidenceStep(item, section, index, line, issue, !!state.noMetrics)
      if (!state.handled.includes(step.id)) evidence.push({ step, score: score + weight, group })
    }
    for (const [i, v] of lines.entries()) {
      const token = key(v)
      if (token.length > 24 && seen.has(token)) flag('duplicate', topic === 'prune' ? 42 : 30, i)
      else if (dutyOpening.test(v)) flag('action', 28, i)
      else if (v.length > 180) flag('length', topic === 'prune' ? 35 : 22, i)
      seen.add(token)
    }
    if (
      item.details.length < 3580 &&
      !state.handled.some(
        (id) => id.startsWith(group + '.action.') || id.startsWith(group + '.length.'),
      ) &&
      item.title.trim() &&
      (!item.details.trim() ||
        lines.filter(Boolean).length < 2 ||
        preferred ||
        named ||
        topic === 'evidence')
    )
      flag('detail', !item.details.trim() ? 40 : 12)
  }
  if (topic === 'project' && !r.projects.length) add(entryStep(r, 'projects', 0, 'title'), 'projects0')
  if (topic === 'experience' && !r.experience.length)
    add(entryStep(r, 'experience', 0, 'title'), 'experience0')
  if (draft) {
    const first = early || topic === 'project' ? 'projects' : 'experience'
    add(entryStep(r, first, 0, 'title'), first + '0')
  }
  for (const e of evidence.sort((a, b) => b.score - a.score)) add(e.step, e.group)
  if (!r.role.trim()) add(title)
  if (!r.name.trim()) add(name)
  for (const { item, section, index } of jobs) {
    const group = section + index
    if (section === 'experience' && !item.subtitle) add(entryStep(r, section, index, 'subtitle'), group)
    if (section === 'experience' && !item.dates) add(entryStep(r, section, index, 'dates'), group)
  }
  if (!r.contact.trim()) add(contact)
  if (weakSummary) add(summary)
  if (!r.skills.trim() || flatSkills) add(skills)
  if (!r.education.length && (early || draft || state.handled.includes('experience0.title')))
    add(entryStep(r, 'education', 0, 'title'), 'education0')
  for (const [i, item] of r.education.entries()) {
    for (const k of ['title', 'subtitle', 'dates'] as const)
      if (!item[k]) add(entryStep(r, 'education', i, k), 'education' + i)
  }
  for (const [i, item] of r.projects.entries()) {
    if (!item.subtitle && item.details.length < 250)
      add(entryStep(r, 'projects', i, 'subtitle'), 'projects' + i)
    if (!item.link && !item.extraLinks?.length) add(entryStep(r, 'projects', i, 'link'), 'projects' + i)
  }
  if (!tasks.length && topic === 'review') {
    const job = jobs.find(
      ({ item, section, index }) =>
        item.details.length < 3580 && !state.handled.some((id) => id.startsWith(section + index + '.')),
    )
    if (job)
      add(
        evidenceStep(job.item, job.section, job.index, undefined, 'detail', !!state.noMetrics),
        job.section + job.index,
      )
  }
  return tasks[0]
}

function advice(r: Resume, topic: Topic, request: string, step?: CoachStep) {
  if (topic === 'prune') {
    if (/\b(?:hobbies|interests)\b/i.test(request))
      return 'I’d only include a hobby if it shows a skill the job calls for.'
    if (/\b(?:school|class (?:10|12))\b/i.test(request))
      return 'If you have a higher qualification, I’d leave out school results unless the employer asks for them.'
    if (step?.target.kind === 'bullet' && step.target.issue === 'duplicate') return step.why
    if (/\breferences\b/i.test(request))
      return 'You can usually leave references off your résumé. Have them ready in case the employer asks.'
    if (genericOpening.test(r.summary))
      return 'I’d cut the general description at the start. A specific example of your work will say more.'
    return 'I’d leave out personal ID numbers, references on request and any skills you wouldn’t want to discuss in an interview.'
  }
  if (!step)
    return 'We’ve covered the main points. Give the names, dates and links one last look before you send it.'
  if (step.target.kind === 'field' && step.target.field === 'summary' && genericOpening.test(r.summary))
    return 'Your opening could describe many applicants. Let’s make it sound more like you.'
  return step.why
}

export function startCoaching(
  r: Resume,
  state: Coaching = { handled: [] },
  topic: Topic = 'build',
  request = '',
  skipped: string[] = [],
): Reply {
  const step = plan(r, state, topic, request, skipped)
  return {
    text: advice(r, topic, request, step),
    coach: { handled: state.handled, noMetrics: state.noMetrics, step },
  }
}

export function continueCoaching(r: Resume, state: Coaching, skipped: string[], note: string): Reply {
  const next = startCoaching(
    r,
    {
      handled: [...new Set([...state.handled, ...(state.step ? [state.step.id] : [])])],
      noMetrics: state.noMetrics,
    },
    'build',
    '',
    skipped,
  )
  return { ...next, text: [note, next.text].filter(Boolean).join(' ') }
}

type Options = {
  saved?: Resume
  version?: number
  skipped?: string[]
}
const stop =
  /^(?:i want to |let['’]s )?(?:stop|done|pause|exit|quit|finish|end)(?: (?:the )?(?:coach(?:ing)?|review|interview|questions))?(?: for now)?$/i
const pass =
  /^(?:skip(?: (?:this(?: one| question)?|it|for now))?|pass|next(?: question)?|not (?:applicable|now|relevant)|n\/a|none|no(?: (?:thanks|link|projects?))?|leave (?:it|this) out|(?:i )?(?:don['’]?t|do not) (?:have (?:one|a link|any projects?)|want to (?:share|include|add|answer)(?: (?:this|it|that))?))$/i
const askExample =
  /^(?:(?:(?:give|show) (?:me )?(?:an? )?)?(?:example|sample|hint|help)|what (?:do you|does (?:this|that)) mean|how (?:do|should|can) i answer(?: this)?|(?:i(?:['’]?m| am) )?not sure(?: .*)?|(?:i )?(?:don['’]?t|do not) know(?: (?:what|how|where) .*)?|no idea|i['’]?m stuck)$/i
const newToWork =
  /^(?:i have (?:0|zero) (?:work )?experience|i haven['’]?t worked(?: anywhere)?(?: yet)?|(?:i(?:['’]?m| am) )?(?:a )?(?:fresher|(?:recent |new )?graduate|student)(?: with no (?:work )?experience)?|(?:i )?(?:(?:(?:have|got) )?no |(?:don['’]?t|do not) have (?:any )?)(?:prior |professional |work |job )*experience(?: yet)?|i(?:['’]?ve| have)? never (?:worked|had a job)(?: before)?)$/i
const greeting = /^(?:hey|hi|hello|good (?:morning|evening|afternoon))(?: there| udbhavi)?$/i
const thanks = /^(?:thanks|thank you|thx)(?: so much| a lot| for (?:your help|that|this|helping))?$/i
const terminal = /[.!?。]$/
function sentence(s: string) {
  const line = clean(s).replace(
    /^I (?=(?:built|added|led|wrote|developed|implemented|managed|fixed|handled|created|reduced|improved|designed|analy[sz]ed|set up|tested|maintained|deployed|worked|introduced|ran|organized|trained|delivered|identified|automated|supported|owned|integrated|configured|shipped|prepared|cut|used)\b)/i,
    '',
  )
  const value = line.replace(/^[a-z]/, (c) => c.toUpperCase())
  return !value || terminal.test(value) ? value : value + '.'
}
function resolveEntry(raw: string, section: Work | 'education') {
  const parts = raw.split(/\s*\|\s*/)
  const first = parts[0]
  if (parts.length === 1 && section === 'projects') {
    const match = first.match(
      /^(?:i (?:built|created|made|worked on) (?:a |an )?(?:project (?:called |named )?)?|(?:it(?:'s| is) )?(?:called |named ))?(.+?)(?: (?:using|built (?:with|in)) (.+))?$/i,
    )
    if (match)
      return {
        title: match[1].replace(/\.$/, ''),
        subtitle: match[2]?.replace(/\.$/, '') || '',
        dates: '',
      }
  }
  if (parts.length === 1 && section === 'education') {
    const comma = first.match(/^([^,]+),\s*([^,]+),\s*((?:19|20)\d\d)$/)
    if (comma) return { title: comma[1], subtitle: comma[2], dates: comma[3] }
    const match = first.match(
      /^(?:i (?:earned|completed|got) (?:an? )?)?(.+?) (?:at|from) (.+?)(?: (?:in )?((?:19|20)\d\d))?\.?$/i,
    )
    if (match) return { title: match[1], subtitle: match[2], dates: match[3] ?? '' }
  }
  if (parts.length === 1 && section === 'experience') {
    const employerFirst = first.match(
      /^i (?:work|worked) at (.+?) as (?:an? )?(.+?)(?: (?:from )?((?:since )?(?:19|20)\d\d.*?))?\.?$/i,
    )
    if (employerFirst)
      return { title: employerFirst[2], subtitle: employerFirst[1], dates: employerFirst[3] ?? '' }
    const match = first.match(
      /^(?:(?:i (?:(?:worked|work) as|was|am)|i['’]m) (?:an? )?)?(.+?) at (.+?)(?: (?:from )?((?:since )?(?:\p{L}+ )?(?:19|20)\d\d.*?))?\.?$/iu,
    )
    if (match) return { title: match[1], subtitle: match[2], dates: match[3] ?? '' }
  }
  return { title: first, subtitle: parts[1] ?? '', dates: parts[2] ?? '' }
}

function guidedProposal(r: Resume, next: Resume, state: Coaching, text: string): Reply {
  const result = schema.safeParse(next)
  if (!result.success)
    return {
      text: 'That answer doesn’t fit this field. Try a shorter answer, with one entry at a time.',
      coach: state,
    }
  if (JSON.stringify(result.data) === JSON.stringify(schema.parse(r)))
    return {
      text: 'That’s already in this draft. Tell me something different or skip this question.',
      coach: state,
    }
  return {
    text,
    change: documentChange(result.data),
    reviewOnly: true,
    coach: {
      handled: state.handled,
      noMetrics: state.noMetrics,
      step: state.step,
      canRevise: state.canRevise,
    },
  }
}

async function answer(r: Resume, state: Coaching, step: CoachStep, request: string): Promise<Reply> {
  const target = step.target
  const repeat = (text: string): Reply => ({ text, coach: state })
  const next = structuredClone(r)
  let raw = request.trim().replace(/^["“](.+)["”]$/, '$1')
  const noTitle = target.kind === 'entry' && target.section === 'experience' && target.field === 'title' &&
    /^i (?:have no|don['’]t have(?: an?)?)(?: formal| official| job)? title[,;]\s*(?:but )?i (?:managed|worked|handled|supported|created|designed|led|built|maintained)\b/i.test(raw)
  if (noTitle && target.kind === 'entry' && !r.experience[target.index]?.details && !/[?\n]/.test(raw)) {
    const contribution = raw.replace(/^[^,;]+[,;]\s*(?:but )?/i, '')
    next.experience[target.index] = { ...(r.experience[target.index] ?? emptyEntry()), details: sentence(contribution) }
    return guidedProposal(r, next, state, 'We can describe the work without guessing a job title. Does this sound right?')
  }
  if (target.kind === 'bullet' || (target.kind === 'field' && target.field === 'summary')) {
    // Retain the concrete contribution after a disclaimer, without claiming
    // the tool or qualification the applicant explicitly said they lack.
    raw = raw.replace(/^i (?:have no|don['’]t know|do not know|don['’]t have) [^,;]{1,90}[,;]\s*(?:but )?(?=i (?:built|created|developed|implemented|managed|designed|wrote|improved|fixed|tested|led|supported)\b)/i, '')
  }
  const propose = (text: string) => guidedProposal(r, next, state, text)
  if (
    !raw ||
    key(raw) === key(step.example) ||
    /^(?:nope|yep|sounds great|that works|looks good|save it|yes|yeah|ok(?:ay)?|sure|go ahead|do it|sounds good|add it|use (?:it|this|that|(?:your |the )?example)|make (?:one|something|it) up|invent .+)$/i.test(
      raw.replace(/[.!]+$/, ''),
    )
  )
    return repeat('Let’s use your own experience. A few words are enough to start.')
  if (
    /^(?:i(?:’m|'m| am) (?:confused|unsure|stuck)|i (?:can['’]?t|cannot|don['’]?t|do not) (?:remember|recall|know|understand|have)|i have no|not sure|thank(?:s| you)|please help)\b/i.test(
      raw,
    )
  )
    return repeat('We can leave this out for now. You can always come back to it.')
  if (target.kind === 'entry') {
    const list = next[target.section]
    const row = list[target.index] ?? emptyEntry()
    if (target.index > list.length || target.index >= 15)
      return repeat('This section is full. Choose a different entry in Edit.')
    if (target.field === 'link') {
      if (!URL.canParse(raw))
        return repeat('Paste a complete public URL beginning with https:// or skip this question.')
      const url = new URL(raw)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        return repeat('Use a public http or https link without sign-in details.')
      row.link = raw
    } else if (target.field === 'title') {
      if (raw.split('|').length > 3)
        return repeat('Let’s take one at a time. A name and a few details are enough.')
      const fields = resolveEntry(raw, target.section)
      if (!fields.title.trim()) return repeat('Start with the title or project name.')
      row.title = fields.title
      row.subtitle ||= fields.subtitle
      row.dates ||= fields.dates
    } else {
      if (target.field === 'dates' && !/\b(?:(?:19|20)\d{2}|present|current|ongoing|now)\b/i.test(raw))
        return repeat('Include a year or skip the dates for now. I won’t guess.')
      row[target.field] = raw
    }
    list[target.index] = row
    return propose('Here’s how that would look on your résumé.')
  }
  if (target.kind === 'field' && target.field !== 'summary') {
    let value = raw
    if (target.field === 'role')
      value = raw
        .replace(
          /^I (?:want to |am (?:looking|trying) to )?(?:pivot|switch|transition) from .+? to /i,
          '',
        )
        .replace(
          /^(?:I(?:’m|'m| am) (?:looking for|applying for|targeting)|my target role is|the role is|I want to be) (?:an? )?/i,
          '',
        )
        .replace(/[.!]$/, '')
    if (target.field === 'name')
      value = raw.replace(/^(?:I(?:’m|'m| am)|my name is|call me) /i, '').replace(/\.$/, '')
    if (target.field === 'contact') {
      value = raw.replace(/^(?:my (?:email|phone)(?: address| number)? is|reach me at) /i, '')
        .replace(/(?:,\s*| and )my (?:email|phone)(?: address| number)? is /gi, ' | ')
      if (!/@|(?:\d[\s().-]*){7}|https?:\/\/|\w+\.\w+/.test(value))
        return repeat(
          'Use an email, phone or public profile link. You can also skip contact details for now.',
        )
    }
    if (target.field === 'skills')
      value = raw.replace(/^(?:I (?:know|use|used)|my skills (?:are|include)) /i, '')
    next[target.field] = value
    return propose(
      target.field === 'skills'
        ? 'Here’s how your skills would read.'
        : 'I’d put this at the top of your résumé.',
    )
  }
  const bullet = target.kind === 'bullet'
  const row = bullet ? next[target.section][target.index] : undefined
  if (bullet && !row)
    return repeat('That entry has changed. Start a fresh review to choose a current line.')
  const lines = row?.details.split('\n') ?? []
  const at = bullet ? target.line : undefined
  const original = bullet ? (at === undefined ? '' : clean(lines[at] ?? '')) : r.summary
  if (
    at !== undefined &&
    target.kind === 'bullet' &&
    target.issue === 'duplicate' &&
    /^(?:remove|delete|drop|omit) (?:this |the )?(?:duplicate|repeat(?:ed)?(?: bullet| point)?|this point)$/i.test(
      raw,
    )
  ) {
    lines.splice(at, 1)
    row!.details = lines.join('\n')
    return propose('Only the repeated point under “' + step.label + '” would be removed.')
  }
  if (!bullet && /^(?:remove|omit|drop|delete|skip) (?:this |my |the )?summary$/i.test(raw)) {
    next.summary = ''
    return propose(
      'This leaves the rest of your résumé intact. Compare the page with and without the introduction.',
    )
  }
  if (
    raw.length > 1000 ||
    (raw.split(/\s+/).length < 3 &&
      !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{5}/u.test(raw)) ||
    /^https?:\/\//.test(raw)
  )
    return repeat(
      'Give me a short description of the action, method or outcome in your own words. A single sentence works.',
    )
  if (
    /\b(?:make up|invent|fabricate|pretend|fake (?:a |some )?numbers?|(?:guess|estimate) (?:a |the )?(?:number|impact|percent|metric))\b/i.test(
      raw,
    )
  )
    return repeat(
      'Let’s stick with what you can verify. Describe a decision, test or observed change without estimating a number.',
    )
  if (key(original) === key(raw) || lines.some((l) => key(l) === key(raw)))
    return repeat('That point is already here. What’s one new detail, or would you like to skip it?')
  const proposed = sentence(raw.replace(/\s+/g, ' '))
  if (!proposed || /\n/.test(proposed))
    return repeat('Try one short sentence. No changes have been made.')
  let note = ''
  if (bullet && row) {
    if (lines.some((v, i) => i !== at && key(v) === key(proposed)))
      return repeat('This would repeat an existing bullet. Try a different example or skip.')
    const lost = original
      .match(/(?:[$£€₹]\s*)?\d+(?:[.,]\d+)*(?:%|\+|×)?|https?:\/\/\S+/g)
      ?.some((s) => !proposed.includes(s))
    if (at !== undefined && !lost) {
      lines[at] = proposed
      note += 'I’d put your contribution first.'
    } else {
      lines.push(proposed)
      note += lost
        ? 'I kept the original line so you won’t lose a number or link.'
        : 'Here’s how I’d describe your part.'
    }
    row.details = lines.join('\n').trim()
  } else {
    next.summary = proposed
    note += 'How does this sound as an opening?'
  }
  return propose(note)
}

// Commands and selections keep working in an interview. Never quietly
// turn an instruction, a question or a refusal into résumé content.
export async function coachTurn(
  r: Resume,
  request: string,
  history: Message[],
  options: Options = {},
): Promise<Reply | undefined> {
  const { skipped = [], version } = options
  const active = activeCoaching(history, version)
  const previous = history.findLast((m) => m.from === 'studio' && m.coach)?.coach
  const q = request
    .trim()
    .replace(/[!?.]+$/, '')
    .trim()
  const intent = q
    .replace(/^(?:(?:please|(?:can|could|would) (?:you|we))\s+)+/i, '')
    .replace(/,? please$/i, '')
  if (request.includes('\nSelected PDF text:')) return
  const pending = history[pendingCoachIndex(history, version)]
  const revising = /^(?:actually\b|i meant\b|(?:change (?:it|that|this) to|replace (?:it|that|this) with) )/i.test(q)
  if (pending && revising && (!pending.coach?.canRevise ||
    /^actually[, ]+(?:no\b|wait\b|stop\b|hold on\b|leave\b|change\b|switch\b|set\b|update\b|go\b|skip\b|remove\b|delete\b|don['’]t\b|pause\b|cancel\b)/i.test(q)))
    return { text: 'I left your preview alone. Save it to keep it, or skip it before moving on.' }
  if (pending?.coach?.canRevise && pending.coach.step) {
    const correction = q.match(
      /^(?:actually[, ]+|i meant |(?:change (?:it|that|this) to|replace (?:it|that|this) with) )(.+)$/i,
    )
    if (
      correction &&
      !request.includes('?') &&
      !/^(?:please |can |could |make |rewrite |shorten |remove |delete |skip |don['’]?t |no$)/i.test(
        correction[1],
      )
    ) {
      const target = pending.coach.step.target
      const saved = options.saved ?? r
      const prose = target.kind === 'bullet' || (target.kind === 'field' && target.field === 'summary')
      const fragment = correction[1].match(/^(.+?)\s*,?\s+(?:not|instead of|rather than)\s+(.+)$/i)
      const clarify = {
        text: 'I kept the preview as it is. Could you send the full corrected line so I know exactly what to change?',
      }
      if (fragment) {
        // Edit only the proposed line, never an adjacent saved bullet.
        const next = structuredClone(r)
        let value: string
        let update: (line: string) => void
        if (target.kind === 'bullet') {
          const row = next[target.section][target.index]
          const before = saved[target.section][target.index].details.split('\n')
          const lines = row.details.split('\n')
          const changed = lines.flatMap((line, i) => (line !== before[i] ? [i] : []))
          if (changed.length !== 1) return clarify
          const i = changed[0]
          value = lines[i]
          update = (line) => {
            lines[i] = line
            row.details = lines.join('\n')
          }
        } else if (target.kind === 'field') {
          value = next[target.field]
          update = (line) => {
            next[target.field] = line
          }
        } else {
          const row = next[target.section][target.index]
          value = row[target.field] ?? ''
          update = (line) => {
            row[target.field] = line
          }
        }
        const [, proposed, old] = fragment
        const unit = old.match(/^\d+(?:\.\d+)?(\s+\p{L}+|%)$/u)?.[1]
        const replacement = unit && /^\d+(?:\.\d+)?$/.test(proposed) ? proposed + unit : proposed
        const numeric = replacement.match(/^(\d+(?:\.\d+)?)(\s+\p{L}+|%)$/u)
        const needle = numeric && /^\d+(?:\.\d+)?$/.test(old) ? old + numeric[2] : old
        const escaped = needle.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&')
        const matches = [
          ...value.matchAll(new RegExp('(?<![\\p{L}\\d])' + escaped + '(?![\\p{L}\\d])', 'giu')),
        ]
        if (
          matches.length !== 1 ||
          needle.length > 100 ||
          replacement.length > 100 ||
          (target.kind === 'entry' && target.field === 'link')
        )
          return clarify
        const at = matches[0].index
        update(value.slice(0, at) + replacement + value.slice(at + needle.length))
        return guidedProposal(
          saved,
          next,
          pending.coach,
          'I changed just that part. Does this look right?',
        )
      }
      if (
        prose &&
        (/^[\d$£₹€]|^(?:for|in|at|with|by|using|about|only|around|over|under)\b/i.test(correction[1]) ||
          correction[1].split(/\s+/).length < 4)
      )
        return clarify
      const revised = await answer(options.saved ?? r, pending.coach, pending.coach.step, correction[1])
      // A failed correction leaves the same proposal available for review.
      if (!revised.change) return { text: revised.text }
      return revised
    }
  }
  if (
    pending &&
    /^(?:yes(?:,? please)?|yep|yeah|ok(?:ay)?|looks good(?: to me)?|sounds good|sure|go ahead|no(?:,? thanks)?|nope|what now|how do i save this)$/i.test(
      q,
    )
  )
    return { text: 'This is still a preview. Say “save it” to keep it or “skip” to move on.' }
  const stay = (text: string): Reply => ({
    text,
    ...(active && { coach: { ...active, followUp: true } }),
  })
  if (pending && stop.test(intent))
    return {
      text: 'We can pause here. Your preview is still here when you’re ready to save or skip it.',
    }
  if (active?.step && stop.test(intent))
    return { text: 'We can pick this up whenever you’re ready. Just say “continue”.' }
  if (thanks.test(q)) return stay('You’re welcome!')
  if (greeting.test(q)) {
    if (active) return stay('Hi! Take your time. A few words are enough.')
    const opening = startCoaching(r, previous, 'review', '', skipped)
    return { ...opening, text: 'Hi! ' + opening.text }
  }
  if (
    previous &&
    /^(?:resume|continue|carry on|let['’]?s continue|pick up where we left off)(?: (?:the )?(?:coach(?:ing)?|review|interview))?$/i.test(
      intent,
    )
  )
    return startCoaching(r, previous, 'build', '', skipped)
  if (!pending && !r.experience.length && newToWork.test(q)) {
    const handled = [...new Set([...(previous?.handled ?? []), 'experience0.title'])]
    const next = startCoaching(r, { handled, noMetrics: previous?.noMetrics }, 'project', '', skipped)
    return { ...next, text: 'You don’t need a paid job to show your skills. ' + next.text }
  }
  if (
    active?.step &&
    /^(?:i )?(?:don't|don’t|do not|didn't|didn’t|did not|can't|can’t|cannot) (?:remember|recall|know)(?: (?:my |the |those )?(?:exact )?(?:dates?|year|month|name|details))?$/i.test(
      q,
    ) &&
    active.step.target.kind === 'entry' &&
    active.step.target.field === 'dates'
  )
    return stay('No need to guess. You can share just the years, or skip the dates for now.')
  if (
    active?.step &&
    /^(?:(?:i['’]?m |i am )?(?:still )?(?:stuck|lost|confused|overwhelmed|nervous|anxious)\b.*|(?:bhai )?(?:pls|please) help(?: me)?|i (?:really )?(?:have no idea|can['’]?t think of anything).*)$/i.test(
      q,
    )
  ) {
    return stay(
      active.step.target.kind === 'bullet'
        ? 'Let’s start smaller. What’s one task you remember doing on a normal day?'
        : 'Take your time. A few words are enough, and you can skip this for now.',
    )
  }
  if (active?.step?.target.kind === 'entry' && active.step.target.field === 'link') {
    if (/^(?:yes|yep|yeah|sure)$/i.test(q)) return stay('Great, paste the public link here.')
    if (/^(?:nope|no|it['’]s private|private)\b/i.test(q))
      return continueCoaching(r, active, skipped, 'We’ll leave the link out.')
  }
  if (active?.step && pass.test(intent))
    return continueCoaching(r, active, skipped, 'We can leave that out.')
  if (active?.step && askExample.test(intent))
    return stay(
      'Here’s an example you can adapt using your own details.\n\n“' + active.step.example + '”',
    )
  const reset = resetsChat(q)
  const noMetric = noNumbers.test(q)
  const topic = reset ? 'review' : noMetric ? 'evidence' : topics(intent)
  const state: Coaching = {
    handled: reset ? [] : (previous?.handled ?? []),
    noMetrics: reset ? false : noMetric || previous?.noMetrics,
  }
  if (noMetric && active?.step && active.step.target.kind !== 'bullet')
    return stay('You can leave numbers out. Just share what you remember.')
  const project = q.match(/^(?:add|create) (?:a |an? new )?project (?:called |named )?(.+)$/i)
  if (
    project &&
    !/\b(?:link|url|details|bullet|to(?!-)|and then)\b/i.test(project[1]) &&
    r.projects.length < 15
  ) {
    const step = entryStep(r, 'projects', r.projects.length, 'title')
    return answer(r, { ...state, step }, step, project[1])
  }
  if (noMetric && active?.step?.target.kind === 'bullet') {
    const target = active.step.target
    const item = r[target.section][target.index]
    if (item) {
      const step = evidenceStep(item, target.section, target.index, target.line, target.issue, true)
      const detail = request.match(/\bbut (.{18,})$/i)?.[1]
      if (detail) return answer(r, { ...state, step }, step, detail)
      return {
        text: 'That’s okay. You can show the difference you made without a number.',
        coach: { ...state, step },
      }
    }
  }
  if (topic === 'prune' && /\b(?:hobbies|interests|high school|references|personal details)\b/i.test(q))
    return stay(advice(r, topic, request))
  if (topic) {
    return startCoaching(r, state, topic, request, reset ? [] : skipped)
  }
  if (!active?.step) return
  const withQuestion = q.match(/^(I .+?)[,.;]\s*(?:how (?:should|can|do) I (?:phrase|word|describe|write) (?:that|this|it)|can you (?:phrase|word|rewrite) (?:that|this|it))$/i)
  if (withQuestion && active.step.target.kind === 'bullet')
    return answer(r, active, active.step, withQuestion[1])
  if (
    /^(?:skip|jump|set|change|rewrite|make|switch|apply|use (?:the|a|an)|replace|format|shorten|move|reorder|tailor|fit|fix|check|edit|add|improve|undo|export|highlight|center|hide|show|remove|delete|write|update|draft|polish|help|suggest|review|summari[sz]e|try again|go back)\b/i.test(
      intent,
    ) &&
    !/^(?:remove|delete) (?:the )?(?:duplicate|repeated bullet|this point|summary)$/i.test(q)
  )
    return stay(
      'I’m not sure which wording you want. You can give me the exact text, or we can keep going.',
    )
  if (
    /\?\s*$/.test(request) ||
    /^(?:who|where|when|which|what|why|how|could|can|will|do|does|would|should|is it|is that|are you)\b/i.test(
      q,
    )
  ) {
    return stay(active.step.why + ' For example, “' + active.step.example + '”')
  }
  return answer(r, active, active.step, request)
}
