// One AbortSignal belongs to one request. Worker callbacks can run on behalf
// of different callers, so associate measurements with that exact signal.
type Work = 'chat' | 'draft' | 'preview'
type Durations = {
  modelCalls: number
  imagesSent: number
  modelMs: number
  renders: number
  queueMs: number
  renderMs: number
}
export type TurnTiming = Durations & {
  operation: Work
  outcome: 'completed' | 'cancelled' | 'failed'
  totalMs: number
}
const active = new WeakMap<AbortSignal, Durations>()
const log = (metrics: TurnTiming) => console.info(JSON.stringify({event:'studio_timing',...metrics}))

// Deliberately omit input, output, identifiers and exception details. Timings
// cover orchestration up to the checked result, not the subsequent DB write.
export async function trackWork<T>(
  operation:Work,
  signal:AbortSignal,
  run:()=>Promise<T>,
  report:((metrics:TurnTiming)=>void)|undefined = process.env.STUDIO_TIMINGS==='true' ? log : undefined,
) {
  if (!report) return run()
  const stats:Durations={modelCalls:0,imagesSent:0,modelMs:0,renders:0,queueMs:0,renderMs:0}
  active.set(signal,stats)
  const start=performance.now()
  let completed=false
  try {
    const result=await run()
    completed=true
    return result
  } finally {
    active.delete(signal)
    report({
      operation,
      outcome:signal.aborted?'cancelled':completed?'completed':'failed',
      ...stats,
      modelMs:Math.round(stats.modelMs),
      queueMs:Math.round(stats.queueMs),
      renderMs:Math.round(stats.renderMs),
      totalMs:Math.round(performance.now()-start),
    })
  }
}

export function timeModel(signal:AbortSignal|undefined,images:number) {
  const stats=signal && active.get(signal)
  if (!stats) return
  const start=performance.now()
  stats.modelCalls++
  stats.imagesSent+=images
  return ()=>{stats.modelMs+=performance.now()-start}
}

export function timeRender(signal?:AbortSignal) {
  const stats=signal && active.get(signal)
  if(!stats) return
  const queued=performance.now()
  let started:number|undefined
  return {
    dispatch(){
      started=performance.now()
      stats.renders++
    },
    finish(){
      const end=performance.now()
      stats.queueMs+=(started??end)-queued
      if(started!==undefined) stats.renderMs+=end-started
    },
  }
}
