// Keep both campus views on a single schedule. Deadlines retain the fraction
// of a monitor refresh left over from the previous frame.
export function createFrameClock() {
  let deadline = 0
  let previousRate = 0

  return {
    reset() {
      previousRate = 0
    },
    due(now, rate) {
      const interval = 1000 / rate
      if (rate !== previousRate) {
        previousRate = rate
        deadline = now
      }
      if (now + 0.2 < deadline) return false
      deadline = now - deadline >= interval ? now + interval : deadline + interval
      return true
    }
  }
}
