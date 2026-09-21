export const relativeTime = (timestamp: number, now = Date.now()): string => {
  const elapsed = Math.max(0, now - timestamp)
  const minute = 60_000
  const hour = 60 * minute
  const day = 24 * hour
  const week = 7 * day
  const month = 30 * day
  const year = 365 * day

  if (elapsed < minute) {
    return "now"
  }

  if (elapsed < hour) {
    return `${Math.floor(elapsed / minute)}m`
  }

  if (elapsed < day) {
    return `${Math.floor(elapsed / hour)}h`
  }

  if (elapsed < week) {
    return `${Math.floor(elapsed / day)}d`
  }

  if (elapsed < month) {
    return `${Math.floor(elapsed / week)}w`
  }

  if (elapsed < year) {
    return `${Math.floor(elapsed / month)}mo`
  }

  return `${Math.floor(elapsed / year)}y`
}
