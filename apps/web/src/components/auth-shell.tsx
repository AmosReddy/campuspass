import type { ReactNode } from "react";

/** Shared frame for login/signup pages. */
export function AuthShell({ title, intro, children, footer }: { title: string; intro?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md space-y-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold sm:text-4xl">{title}</h1>
        {intro && <p className="text-ink-soft">{intro}</p>}
      </div>
      <div className="rounded-xl border border-line bg-card p-6 sm:p-7">{children}</div>
      {footer && <div className="text-center text-[15px] text-ink-soft">{footer}</div>}
    </div>
  );
}

/** Only allow same-site relative redirects after login (no open-redirect to other sites). */
export function safeNext(next: string | null, fallback: string): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}
