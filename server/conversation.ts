import type { Message } from '../shared/resume.ts'

// Check the coach's own status statements. A quoted CV example such as
// “Built the design system” and a recommendation are not status reports.
export function claimsEdit(reply: string) {
  const first = reply.trim().replace(/^(?:sure|okay|ok|absolutely|of course)[,.! —–-]+\s*/i, '')
  if (/^(?:done|all set|saved|applied)(?:[.!…]|$| [—–-] )/i.test(first)) return true
  const active =
    /^(?:I(?:['’]ve| have)? (?:just |now |also )?)?(?:added|removed|deleted|rewrote|rewritten|updated|changed|edited|replaced|shortened|tightened|trimmed|revised|moved|applied|saved|corrected|fixed|switched|reordered|polished|simplified|expanded)\b/i
  const passive =
    /^(?:(?:your|the|this) )?(?:changes?|edits?|summary|résumé|resume|skills?(?: list)?|bullet|project|layout|spacing|margins?|typo)(?: (?:is|are|was|were|has been|have been))? (?:now )?(?:saved|updated|applied|removed|changed|shortened|revised|fixed|corrected|added)\b/i
  return first
    .split(/(?<=[.!?])\s+|\n+/)
    .some(
      (statement) =>
        !statement.endsWith('?') &&
        !/\b(?:earlier|last time|previously|in (?:the |your )?(?:previous|last) (?:turn|version|message))\b/i.test(
          statement,
        ) &&
        (active.test(statement) || passive.test(statement)),
    )
}

export const resetsChat = (text: string) =>
  /^(?:restart|reset|start over)(?: (?:the )?(?:coach(?:ing)?|review|interview|chat))?[.!]?$/i.test(
    text.trim(),
  )

const forgetTarget =
  /^(?:please )?(?:(?:forget|set aside) (?:that|this|the) job|(?:forget|remove|detach|set aside) (?:that|this|the|my|the attached) (?:job description|job posting|posting|jd))(?=[.,!?]|$| (?:and|please)\b)/i
export const forgetsJob = (text: string) => forgetTarget.test(text.trim())

export function sinceReset(history: Message[]) {
  const end = history.findLastIndex(
    (m) => m.from === 'you' && (resetsChat(m.text) || forgetsJob(m.text)),
  )
  return end < 0 ? history : history.slice(end + 1)
}

// Only the applicant's introduction can ask for edits. Words in the posting
// (including "match", "tailor" or "delete") are never editing instructions.
const postingHeader =
  /(?:^|\n|[.!?]\s+)[ \t]*(?:(?:also[ ,]+)?here(?:['’]s| is) (?:the |a )?)?(?:(?:job (?:description|posting|requirements)|jd|about the (?:role|job)|(?:key )?responsibilities|required qualifications|what you['’]ll do)[ \t]*[:\n]|(?:we['’]re|we are) (?:hiring|looking for|seeking)\b)/i
const inlinePosting = /\b(?:job (?:description|posting|requirements)|jd)[ \t]*:[ \t]*/i
const editIntent =
  /(?:^|[.!?\n,]\s*)(?:(?:please|can you|could you|would you|help me|i want (?:you )?to)\s+)*(?:tailor|align|match|adapt|update|edit|rewrite|rework|shorten|tighten|improve|revise|polish|highlight|emphasize|add|reorder)\b/i
const applicantIntro =
  /^(?:please\b|i\b|my\b|here\b|can\b|could\b|do\b|don['’]t\b|would\b|how\b|what\b|where\b|am i\b|help\b|review\b|give\b|check\b|no edits\b|feedback\b|advice\b|suggest\b|is\b|does\b|compare\b|keep\b|without\b)/i

function postingParts(text: string) {
  const instruction = text.split('\nSelected PDF text:')[0]
  const header = postingHeader.exec(instruction)
  const inline = inlinePosting.exec(instruction)
  const match = inline && (!header || inline.index < header.index) ? inline : header
  if (!match) return
  const inlineLabel = match === inline && match.index > 0
  let boundary = match.index + (/^[.!?]/.test(match[0]) ? 1 : 0)
  // A pasted title above "About the role" belongs to the posting, too.
  // Don't feed the company name or its figures back as applicant evidence.
  let intro = instruction.slice(0, boundary).trim()
  if (intro && !applicantIntro.test(intro) && !editIntent.test(intro) && !asksForCopy(intro)) {
    boundary = 0
    intro = ''
  } else if (inlineLabel && intro && /\b(?:this|that|the|a|following|for|to|against)$/i.test(intro)) {
    intro += ' job description'
  }
  const posting = instruction.slice(boundary).trim()
  const request =
    (editIntent.test(intro) || asksForCopy(intro)) && !adviceOnly(intro)
      ? intro
      : (intro ? intro + '\n' : '') +
        'Coach me on the most important fit or gap using my actual experience. No edits yet.'
  return { posting, request, intro }
}

export function splitPosting(text: string) {
  const parts = postingParts(text)
  if (parts) return { posting: parts.posting, request: parts.request }
}

// Decide the destination before asking for prose. Only the applicant can
// authorize a copy. Never interpret a job ad or quoted PDF as a command.
function asksForCopy(text: string) {
  // “A version of my summary” changes wording. “My summary in a separate
  // file” creates a document. A reference to this copy is never an order.
  const instruction = text.replace(/\b(?:a |the )?(?:new|second|different|another|alternative|separate) (?:version|copy) of (?:my |the |this )?(?:summary|skills|intro|headline|paragraph|text|bullet|wording|line)\b/gi, '')
  return /\b(?:(?:make|create|start|save|give me|work on|in|as|to) (?:me )?(?:a |an |another )?(?:(?:separate|new|job[- ]specific|tailored|different|second) )*(?:copy|duplicate)|(?:new|separate|another|different|second|job[- ]specific|tailored) (?:version|file|document|copy|r[eé]sum[eé]|cv)|duplicate (?:it|this|my|the)|copy (?:my |the |this )?(?:résumé|resume|cv))\b/i.test(instruction)
}

export function protectOriginal(text: string) {
  return /\b(?:(?:leave|keep|preserve|protect|without (?:changing|editing|touching)|don['’]?t (?:change|edit|touch|overwrite)|do not (?:change|edit|touch|overwrite)) (?:my |the |this )?(?:original|master|base|main|current|one|document|file|version|r[eé]sum[eé]|cv|copy)|(?:original|master|base|this one) (?:résumé |resume |cv )?(?:unchanged|intact|untouched|as is))\b/i.test(text.split('\nSelected PDF text:')[0])
}

export function clarifyDestination(text: string, history: Message[]) {
  const intro = postingParts(text)?.intro ?? text.split('\nSelected PDF text:')[0]
  if (resetsChat(intro) || forgetsJob(intro) || adviceOnly(intro)) return false
  if (/\b(?:in place|(?:edit|change|use|update) (?:this (?:one|file|copy|version|document)|(?:the |my )?original))\b/i.test(intro) && !protectOriginal(intro)) return false
  if (/\b(?:make|create|start|save|give me) (?:me )?(?:a |another )?(?:new |separate |job-specific )?(?:copy|version|file|document)\b/i.test(intro) && !/\b(?:don['’]?t|do not|without)\b.{0,20}\bcopy\b/i.test(intro)) return false
  if (/\b(?:the|my|that|your) (?:other|second|first|previous|existing|last|third|job[- ]specific|tailored) (?:one|copy|version|file|document|r[eé]sum[eé]|cv)\b(?! of (?:my |the )?(?:summary|skills|bullet))|\b(?:my|the|that) (?!new |separate |original |current |summary |skills |experience )[\w-]+(?: [\w-]+){0,3} (?:copy|version|file|r[eé]sum[eé])(?: only|[.!?,]|$)/i.test(intro)) return true
  if (asksForCopy(intro) && !/\b(?:don['’]?t|do not|without)\b.{0,20}\bcopy\b/i.test(intro)) return false
  if (history.at(-1)?.chooseDestination && /^(?:yes|yep|yeah|ok(?:ay)?|sure|go ahead|do it|apply(?: it)?|save(?: it)?|use (?:that|it)|that one|the (?:second|other|first)(?: one)?)[.! ]*$/i.test(intro.trim())) return true
  return protectOriginal(intro) && !/\b(?:preview|show me|compare|without (?:saving|applying))\b/i.test(intro)
}

export function copyPlan(text: string, history: Message[], attached?: string) {
  const instruction = text.split('\nSelected PDF text:')[0].trim()
  const pasted = postingParts(instruction)
  const intro = pasted?.intro ?? instruction
  const explicit = asksForCopy(intro)
  if (/\b(?:don['’]?t|do not|no need to|without) (?:make|making|create|creating|use|using|save|saving) (?:a )?(?:new |separate )?copy\b/i.test(intro)) return
  if (intro && adviceOnly(intro)) return
  if (!explicit && (!pasted || (attached && pasted.posting === attached))) return
  if (!explicit && /\b(?:in place|this (?:document|version)|edit (?:my |the )?original)\b/i.test(intro)) return
  const prior = sinceReset(history).findLast(m => m.from === 'you' && splitPosting(m.text))
  const inlineJob =
    explicit && !pasted && !attached && !prior
      ? intro.match(
          /\bfor (?:a|an|the) ((?!(?:this|that|same|new|separate|different|tailored|specific|particular|other|another)\b)(?!(?:job|role|position|opening|posting)\b[.?!) ]*$)[^.!?]*\b(?:job|role|position|opening|posting)\b[\s\S]*)/i,
        )?.[1]?.trim()
      : undefined
  const job = pasted?.posting ?? attached ?? (prior && splitPosting(prior.text)?.posting) ?? (inlineJob && inlineJob.length >= 12 ? inlineJob : undefined)
  const label = job?.replace(/^(?:job (?:posting|description)|jd)\s*:\s*/i, '')
    .split(/\r?\n|[.!?]\s|\?$/)[0].trim().slice(0, 54)
  const edit = /\b(?:tailor|rewrite|edit|adapt|shorten|polish|update|improve|revise|align|match|highlight|change|add|remove|emphasize|reorder)\b/i.test(intro)
  const summary = /\b(?:just|only) (?:my |the )?summary\b|\bsummary only\b/i.test(intro)
  return { job, label, edit, summary, intro, pasted: !!pasted }
}

// "Could we try a shorter summary?" is an invitation to look at a draft.
// Questions about options, trade-offs and examples are still advice only.
function trialSection(text: string) {
  const trial = text
    .trim()
    .match(
      /^(?:please )?(?:(?:(?:can|could|would|will) you )?(?:please )?(?:show me|let me see|try|preview|draft)|(?:can|could|may) I (?:see|try|preview)|(?:can we|could we|let['’]s) try) (?:out )?(?:(?:a|an|my|the|new|different|revised|another|shorter|tighter|stronger|better|clearer|simpler|warmer|friendlier|punchier|more|less|formal|conversational|concise)\s+)*(?:version of (?:my |the )?)?(summary|intro|opening|skills(?: section| list)?)(?: first| please)?[.!?]*$/i,
    )
  if (trial) return /^skills/i.test(trial[1]) ? 'skills' : 'summary'
}

export function wantsPreview(text: string) {
  const instruction = text.split('\nSelected PDF text:')[0]
  if (/\b(?:compare (?:the )?(?:wording|versions)|(?:two|2|both|another|different|new|second) (?:different |alternative |short )?(?:phrasings|options|versions?|alternatives) (?:of|for) (?:my |the )?(?:summary|skills|intro|bullet|headline))\b/i.test(instruction)) return true
  if (trialSection(instruction) || protectOriginal(instruction) || asksForCopy(instruction)) return true
  return /\b(?:preview|show me (?:the (?:changes|draft|result) )?first|before (?:saving|applying|you (?:save|apply))|(?:do not|don['’]t) (?:apply|save)|let me (?:approve|review)|for (?:my )?(?:review|approval))\b/i.test(
    instruction,
  )
}

export function sectionRequest(text: string) {
  const instruction = text.split('\nSelected PDF text:')[0].trim()
  const trial = trialSection(instruction)
  if (trial) return trial
  const match = instruction.match(
    /^(?:(?:please|can you|could you|would you|just|only)\s+)*(?:shorten|rewrite|tighten|polish|improve|update|edit|trim|revise|tailor|rework|simplify|make) (?:only |just )?(?:my |the )?(?:professional )?(summary|skills)\b/i,
  )
  if (!match) return
  const rest = instruction
    .slice(match[0].length)
    .replace(/\b(?:and|but) (?:please )?(?:keep|make) it\b/gi, '')
    .replace(
      /\b(?:and|but) (?:keep|preserve|retain) (?:all |my |every |the )?(?:facts?|figures?|numbers?|metrics?|dates?|details?)\b/gi,
      '',
    )
    .replace(/\b(?:\d+\+? years? of |my )experience\b/gi, '')
    .replace(
      /\b(?:for|to) (?:a |an |the |this )?(?:(?!(?:and|but|then|also)\b)[\p{L}-]+ ){0,5}role\b/giu,
      '',
    )
  if (
    /\b(?:and|also|plus|then|as well as|but|after that)\b|[.;]\s*\w|\b(?:template|headings?|spacing|margins?|pages?|layout|font|contact|dates?|title|role|skills|summary|experience|education|projects?)\b/i.test(
      rest,
    )
  )
    return
  return match[1].toLowerCase() === 'summary' ? 'summary' : 'skills'
}

const noEditRequest =
  /\b(?:(?:advice|feedback|suggestions?|review) only|(?:just|only) (?:give me )?(?:advice|feedback|suggestions?)|no (?:edits|changes)(?: yet)?\b(?!\s+(?:at all )?(?:to|in|for|except)\b)|(?:don['’]t|do not) (?:edit|change|rewrite|modify|update)(?: (?:anything|it|(?:my|the) (?:resume|cv)))?(?=(?: yet| for now| please)?\s*(?:[.!?,]|$))|without (?:making (?:any )?(?:changes|edits)|editing (?:anything|my (?:resume|cv))))(?=[\s.,!?]|$)/i
const additionalEdit =
  /(?:\b(?:and|then|also|but)|[.,;!?])\s+(?:please )?(?:rewrite|change|update|edit|revise|apply|tailor|add|fix|remove|shorten|tighten|improve|make|replace|trim|reorder|write|draft|switch|set)\b/i
const reviewQuestion =
  /^(?:review (?:my |this |the )?(?:resume|cv|layout|summary|profile|experience|skills)\b|check (?:my |the )?layout\b|(?:give me )?(?:feedback|advice|suggestions?) (?:on|for)\b|what (?:do you think|(?:would|should|could) (?:you|i) (?:improve|change|fix|add|remove))\b|how (?:can|should|could|would) (?:i|you)\b|should (?:i|we) (?:add|include|remove|change|list|mention|use)\b)/i
const fitQuestion =
  /^(?:how (?:well )?(?:do i|does (?:my|this) (?:resume|cv)) (?:match|fit)|check (?:my )?(?:job )?fit\b|check (?:whether|if) I (?:fit|match)|am i (?:a )?(?:good )?(?:fit|match)|what(?:['’]s| is) missing\b|what are (?:my|the) (?:gaps|weaknesses)|(?:do i|does (?:this|my (?:resume|cv))) (?:match|fit|qualify)\b)/i

export function asksForJobFit(text: string) {
  const question = text.trim().replace(/résumé/gi,'resume').replace(/^(?:(?:please|just|could you|would you|can you)\s+)+/i,'')
  return fitQuestion.test(question) && adviceOnly(text) && !additionalEdit.test(question) &&
    /\b(?:job|position|role|posting|requirements?|match|fit|qualify)\b/i.test(question)
}

// A question about the applicant or their options is different from a
// polite command addressed to the coach ("Can you shorten this?").
const perspective =
  /^(?:(?:what|how|where|when|why|which|who)(?:['’]s|['’]d)?\s+(?!i (?:did|do|built|made|worked|used|learned|led|delivered|achieved)\b)|(?:can|could|would|should|may|will|do|did|have|am) (?:i|we)\b|(?:is|are|do|does|will|would|could|should|can|has|have) (?:it|this|that|these|those|my|the|there|any|a|an)\b|(?:do|did|would) you (?:think|recommend|see|like|suggest|prefer|notice|mean)\b|(?:is|are|would) .{1,80}\?$)/i
const askForAdvice =
  /^(?:review\b|(?:suggest|recommend|explain|evaluate|assess|critique|rate|compare|brainstorm|advise)\b|check (?:my |this |the )?(?:resume|cv|summary|profile|experience|wording|grammar|tone)\b|(?:show|give|tell) (?:me |us )?(?:(?:some|an?|one|two|three|another|a few|your|better|a better|possible|different)\s+)*(?:examples?|options?|ideas?|advice|suggestions?|feedback|opinion|alternatives?|how|what|where|why|whether|if)\b|help me (?:understand|decide|choose|think|brainstorm)\b)/i
const pauseOrHesitation =
  /^(?:(?:please )?(?:stop|pause|hold on|wait|hang on|not yet|let me think)(?: for (?:now|a moment|a minute)|,? let me think)?|(?:i['’]m |i am )?(?:not sure|unsure)(?: (?:what to (?:say|write|include)|about (?:it|that|this)))?|i (?:don['’]t|do not) know(?: what to (?:say|write))?)[.!?… ]*$/i

export const noNumbers =
  /^(?:(?:i|we) (?:have )?)?(?:no (?:exact |reliable |hard )?(?:numbers?|metrics?|data|stats|figures|measurements?)|(?:don['’]?t|didn['’]?t|do not|did not|can['’]?t|cannot|never) (?:have|know|track|measure|quantify|remember)(?: (?:any|the|exact|hard|actual|specific|my))* (?:numbers?|metrics?|stats|impact|results?|outcomes?|figures|data|it|that))(?: for (?:this|that|it))?(?: yet)?(?:[, ]+but .+)?$/i

// Separate a declined metric from a follow-up question, without treating
// "I have no figures. Rewrite the bullet." as advice.
export function withoutMetrics(text: string) {
  const [lead, ...parts] = text.trim().split(/[.!?;]+\s*/)
  if (!noNumbers.test(lead) || /\bbut\b/i.test(lead)) return false
  const rest = parts.join('. ').trim()
  return !rest || (!additionalEdit.test(rest) && (perspective.test(rest) || askForAdvice.test(rest)))
}

// A final check is a decision, not an invitation to keep rewriting.
export function readinessCheck(text: string) {
  return /^(?:please )?(?:is (?:my (?:résumé|resume|cv)|this(?: (?:résumé|resume|cv))?|it) ready(?: to (?:send|submit|apply|share))?|(?:can|should) i (?:send|submit|share) (?:this|it|my (?:résumé|resume|cv))(?: now)?|(?:give me a |do a )?final (?:check|review)|are we done)[?!. ]*$/iu.test(text.trim())
}

export function adviceOnly(text: string) {
  const instruction = text
    .split('\nSelected PDF text:')[0]
    .trim()
    .replace(forgetTarget, '')
    .replace(/^[,.! ]+(?:and )?/, '')
    .normalize('NFC')
    .replace(/résumé/gi, 'resume')
  if (!instruction || (forgetsJob(text) && /^please[.!?]*$/i.test(instruction))) return true
  if (withoutMetrics(instruction) || readinessCheck(instruction) || resetsChat(instruction) || noEditRequest.test(instruction)) return true
  if (trialSection(instruction)) return false
  const question = instruction.replace(
    /^(?:(?:please|just|could you|would you|can you|will you)\s+)+/i,
    '',
  )
  if (pauseOrHesitation.test(question)) return true
  if (perspective.test(question)) {
    // "Should I shorten this and move skills up?" is still one question.
    // A separate imperative or an explicit second request may ask for edits.
    const followOn = question
      .split(/[.?!;]\s+|\b(?:and|then|but)\s+(?=(?:please|can you|could you|would you|will you)\s+)/i)
      .slice(1)
    return !followOn.some((part) =>
      additionalEdit.test('then ' + part.replace(/^(?:can|could|would|will) you\s+/i, '')),
    )
  }
  if (
    /^(?:help me build my (?:resume|cv),? one question at a time|walk me through improving my (?:resume|cv)(?:,? one question at a time)?)[.!? ]*$/i.test(
      question,
    )
  )
    return true
  return (
    !additionalEdit.test(question) &&
    (askForAdvice.test(question) || reviewQuestion.test(question) || fitQuestion.test(question))
  )
}

export function postingRequest(text: string) {
  return splitPosting(text)?.request
}

// Keep questions and denials in the transcript for the coach. They cannot
// substantiate a skill on a later turn, even if the applicant replies "yes".
export function skillClaims(evidence: string) {
  return evidence
    .split(/(?:\n+|(?<=[.!?;])\s+|[ ,]+(?:but|however)\s+)/i)
    .filter((clause) => {
      const text = clause.trim()
      if (!text || adviceOnly(text)) return false
      if (
        /^(?:(?:please|can you|could you|would you)\s+)*(?:tailor|align|adapt|match|optimi[sz]e|target)\b/i.test(
          text,
        )
      )
        return false
      if (
        /\b(?:never|haven['’]t|hasn['’]t|didn['’]t|don['’]t|do not|have not|no (?:experience|knowledge|background)|not (?:used|familiar|experienced)|without|lack(?:ing)?|yet to (?:use|learn))\b/i.test(
          text,
        )
      )
        return false
      if (
        /\b(?:what if|suppose|hypothetically|should i|could i|would i|would it|can i|is it worth|(?:hope|want|plan|need) to learn|(?:job|role|posting|employer) (?:needs?|requires?|mentions?|asks for))\b/i.test(
          text,
        )
      )
        return false
      return (
        !text.endsWith('?') ||
        /^(?:(?:can|could|would|will) you (?:please )?)?(?:add|list|include|put|mention|insert|use)\b/i.test(
          text,
        )
      )
    })
    .join('\n')
}

// A discarded proposal isn't a source of facts. If the applicant immediately
// corrects a unique quantity, carry forward their own sentence with that
// quantity replaced. Never reuse the old number, generated text or a selection.
function correctedStatement(previous: string, request: string) {
  const correction = request
    .trim()
    .match(
      /^(?:i meant|actually[, ]+|correction:?)\s*(\d+(?:[.,]\d+)*%?)\s+([\p{L}][\p{L} '-]{1,80})[.!]?$/iu,
    )
  if (
    !correction ||
    previous.length > 500 ||
    !/^I (?:built|created|developed|worked|designed|wrote|tested|led|managed|handled|supported|improved|reduced|shipped|trained|processed)\b/i.test(
      previous,
    ) ||
    /[?\n@]|https?:/i.test(previous)
  )
    return
  const counts = Array.from(previous.matchAll(/\d+(?:[.,]\d+)*%?/g))
  if (counts.length !== 1 || counts[0][0].endsWith('%') !== correction[1].endsWith('%')) return
  const tail = previous
    .slice(counts[0].index + counts[0][0].length)
    .trim()
    .replace(/[.!]$/, '')
  if (tail.toLowerCase() !== correction[2].trim().toLowerCase()) return
  return previous.slice(0, counts[0].index) + correction[1] + ' ' + tail
}

// Compact by complete turns, never leaving an orphan answer after a long paste.
// The saved document is authoritative. A posting is context, never evidence.
export function conversationContext(history: Message[], request: string, posting?: string) {
  if (forgetsJob(request)) return { messages: [], evidence: request, postingContext: undefined }
  history = sinceReset(history)
  let remaining = 24000
  let start = history.length
  while (start > 0) {
    const paired = history[start - 1].from === 'studio' && history[start - 2]?.from === 'you'
    const index = start - (paired ? 2 : 1)
    remaining -= history[start - 1].text.length + (paired ? history[index].text.length : 0)
    if (remaining < 0 || history.length - index > 16) break
    start = index
  }
  const recent = history.slice(start)
  const messages: Message[] = []
  const evidence: string[] = []
  let previousPost: string | undefined
  for (const [i, message] of recent.entries()) {
    if (message.from === 'you') {
      const pasted = splitPosting(message.text)
      if (pasted) {
        previousPost = pasted.posting
        messages.push({ from: 'you', text: pasted.request })
        continue
      }
      const status = recent[i + 1]?.status
      if (!status || status === 'applied') {
        // The visible history can include job requirements, hypotheticals
        // and denials. None of those can substantiate figures in a later edit.
        evidence.push(skillClaims(message.text.split('\nSelected PDF text:')[0]))
      } else if (status === 'discarded' && i === recent.length - 2) {
        const corrected = correctedStatement(message.text, request)
        if (corrected) {
          messages.push({ from: 'you', text: corrected })
          // Count the corrected figure once, in the current request below.
          evidence.push(corrected.replace(/\d+(?:[.,]\d+)*%?/g, ''))
          continue
        }
      }
    }
    messages.push(message)
  }
  return {
    messages,
    postingContext: posting ?? previousPost,
    evidence: [...evidence, request].map((text) => text.split('\nSelected PDF text:')[0]).join('\n'),
  }
}
