/** "just now", "40 s ago", "5 min ago", "today at 14:05", or the date. */
export function ago(t?: number): string {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const day = new Date(t);
  return day.toDateString() === new Date().toDateString() ? `today at ${day.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : `on ${day.toLocaleDateString()}`;
}
