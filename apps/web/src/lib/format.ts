/** All times are stored in UTC; we display them in Indian Standard Time. */
const TZ = "Asia/Kolkata";

export function dayAndMonth(iso: string): { day: string; month: string; weekday: string } {
  const d = new Date(iso);
  return {
    day: new Intl.DateTimeFormat("en-IN", { day: "numeric", timeZone: TZ }).format(d),
    month: new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: TZ }).format(d),
    weekday: new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: TZ }).format(d),
  };
}

export function timeRange(startIso: string, endIso: string): string {
  const t = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TZ });
  const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: TZ });
  const start = new Date(startIso);
  const end = new Date(endIso);
  // Events that run past midnight (24-hour hackathons) show the end date too.
  const endsOtherDay = day.format(start) !== day.format(end);
  return `${t.format(start)} – ${endsOtherDay ? `${day.format(end)}, ` : ""}${t.format(end)}`;
}

export function fullDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: TZ }).format(new Date(iso));
}

/** "2026-12-05T10:00" in IST for <input type="datetime-local"> ↔ ISO UTC. */
export function isoToLocalInput(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}
export function localInputToIso(local: string): string {
  // the input value is IST wall-clock time
  return new Date(`${local}:00+05:30`).toISOString();
}

export const categoryLabel: Record<string, string> = {
  HACKATHON: "Hackathon",
  WORKSHOP: "Workshop",
  TECH_TALK: "Tech talk",
  CULTURAL: "Cultural",
  COMPETITION: "Competition",
  SPORTS: "Sports",
  OTHER: "Other",
};
