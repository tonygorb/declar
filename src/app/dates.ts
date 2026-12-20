// Dates as the app writes them
/** The day of something from an earlier day, as Settings › Usage writes it ("Dec 14"); nothing for today. */
export function earlierDay(iso: string, now = new Date()) {
  const at = new Date(iso)
  return isNaN(+at) || at.toDateString() === now.toDateString() ? '' : at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
