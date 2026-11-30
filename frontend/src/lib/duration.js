/**
 * A length of time in plain words a person can read at a glance:
 *   45 min        -> "45m"
 *   3h 5m         -> "3h 5m"
 *   25 h 40 min   -> "1d 1h"          (a day is 24 hours, so never "616h")
 *   26 days       -> "26d"
 * Only the two biggest units are shown; the rest is noise on a dashboard card.
 */
export const formatDuration = (totalMinutes) => {
  const minutes = Math.max(0, Math.floor(Number(totalMinutes) || 0));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
};

/** Minutes between two moments (Dates, ISO strings or timestamps); never negative. */
export const minutesBetween = (from, to = new Date()) => {
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 60000));
};
