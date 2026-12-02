/** Builds the ticket email. Pure function → easy to test and to tweak the design. */

export interface TicketEmailData {
  attendeeName: string;
  eventTitle: string;
  collegeName: string;
  venue: string;
  startsAt: Date;
  endsAt: Date;
  ticketsUrl: string;
  qrCid: string;
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Times are stored in UTC; we show them in Indian Standard Time (our users' time zone). */
export function formatWhen(start: Date, end: Date): string {
  const day = new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "Asia/Kolkata" }).format(start);
  const time = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });
  return `${day}, ${time.format(start)} – ${time.format(end)} IST`;
}

export function renderTicketEmail(d: TicketEmailData): { subject: string; html: string; text: string } {
  const when = formatWhen(d.startsAt, d.endsAt);
  const subject = `Your ticket: ${d.eventTitle}`;
  const text = [
    `Hi ${d.attendeeName},`,
    ``,
    `You're registered for ${d.eventTitle} at ${d.collegeName}.`,
    `When: ${when}`,
    `Where: ${d.venue}`,
    ``,
    `Show the QR code in this email (or in My Tickets: ${d.ticketsUrl}) at the entrance.`,
    `It works once — please don't share it.`,
    ``,
    `— CampusPass`,
  ].join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
    <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden">
      <tr><td style="background:#4f46e5;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:bold">CampusPass ticket</td></tr>
      <tr><td style="padding:24px">
        <p style="margin:0 0 12px">Hi ${escape(d.attendeeName)},</p>
        <p style="margin:0 0 16px">You're registered for <strong>${escape(d.eventTitle)}</strong> at ${escape(d.collegeName)}.</p>
        <p style="margin:0 0 4px"><strong>When:</strong> ${escape(when)}</p>
        <p style="margin:0 0 20px"><strong>Where:</strong> ${escape(d.venue)}</p>
        <p style="text-align:center;margin:0 0 8px"><img src="cid:${d.qrCid}" width="240" height="240" alt="Your ticket QR code"></p>
        <p style="text-align:center;font-size:13px;color:#52525b;margin:0 0 20px">Show this QR code at the entrance. It can be scanned only once — don't share it.</p>
        <p style="text-align:center;margin:0"><a href="${escape(d.ticketsUrl)}" style="background:#4f46e5;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block">Open My Tickets</a></p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { subject, html, text };
}

export interface WelcomeEmailData {
  attendeeName: string;
  eventTitle: string;
  collegeName: string;
  venue: string;
  startsAt: Date;
  endsAt: Date;
}

/** Sent right after the student's QR is scanned at the gate. */
export function renderWelcomeEmail(d: WelcomeEmailData): { subject: string; html: string; text: string } {
  const when = formatWhen(d.startsAt, d.endsAt);
  const subject = `Welcome to ${d.eventTitle}!`;
  const text = [
    `Hi ${d.attendeeName},`,
    ``,
    `Welcome to ${d.eventTitle} at ${d.collegeName}! You've been checked in.`,
    `Where: ${d.venue}`,
    `When: ${when}`,
    ``,
    `Have a great time.`,
    `— CampusPass`,
  ].join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
    <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden">
      <tr><td style="background:#0f766e;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:bold">You're in ✓</td></tr>
      <tr><td style="padding:24px">
        <p style="margin:0 0 12px">Hi ${escape(d.attendeeName)},</p>
        <p style="margin:0 0 16px">Welcome to <strong>${escape(d.eventTitle)}</strong> at ${escape(d.collegeName)}! You've been checked in.</p>
        <p style="margin:0 0 4px"><strong>Where:</strong> ${escape(d.venue)}</p>
        <p style="margin:0 0 16px"><strong>When:</strong> ${escape(when)}</p>
        <p style="margin:0">Have a great time.</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { subject, html, text };
}
