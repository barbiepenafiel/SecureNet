// Turns a burst of "something changed" events into as few reloads as possible.
// (No imports, so the tests can load it.)
//
//   • the first call runs at once
//   • after that at most one run per `minMs`, and never two at the same time
//   • calls in between are answered by one run at the end, so the last change
//     is never missed — even when changes keep coming without a pause
//   • with `isVisible`, background tabs don't reload; the next change or poll
//     after they return does

export interface Gated {
  (): void
  cancel(): void
}

export function gated(fn: () => unknown, minMs: number, isVisible: () => boolean = () => true): Gated {
  let timer: ReturnType<typeof setTimeout> | null = null
  let running = false, waiting = false, stopped = false
  let lastEnd = -Infinity

  const run = async () => {
    timer = null
    if (stopped) return
    if (!isVisible()) { waiting = true; return }
    running = true
    waiting = false
    try { await fn() } catch { /* the next change or poll tries again */ }
    running = false
    lastEnd = Date.now()
    if (waiting && !stopped) schedule()
  }
  const schedule = () => {
    if (timer) return
    const wait = Math.max(0, lastEnd + minMs - Date.now())
    if (wait === 0) void run()
    else timer = setTimeout(run, wait)
  }
  const call = () => {
    if (stopped) return
    if (running) { waiting = true; return }
    schedule()
  }
  return Object.assign(call, {
    cancel() {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
    },
  })
}

// Does anything show this tab right now?
export const tabVisible = () => typeof document === 'undefined' || document.visibilityState === 'visible'
