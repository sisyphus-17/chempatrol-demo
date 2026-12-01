export const PATROL_ROUTE = '#/twin/robot/R-03'

export function navigationHash(hash, enabled) {
  const queryStart = hash.indexOf('?')
  const path = queryStart < 0 ? hash : hash.slice(0, queryStart)
  const params = new URLSearchParams(queryStart < 0 ? '' : hash.slice(queryStart + 1))
  if (enabled) params.set('mode', 'navigation')
  else params.delete('mode')
  const search = params.toString()
  return search ? path + '?' + search : path
}

export function onlyNavigationModeChanged(previous, next) {
  if (previous.page !== 'twin' || next.page !== 'twin') return false
  if (['id', 'tab', 'point'].some(key => previous[key] !== next[key])) return false
  if (previous.query.mode === next.query.mode) return false
  const otherParams = route => {
    const params = new URLSearchParams(route.search)
    params.delete('mode')
    params.sort()
    return params.toString()
  }
  return otherParams(previous) === otherParams(next)
}
