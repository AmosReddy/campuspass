"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { Button, buttonClass, cn } from "./ui";

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const pathname = usePathname();
  // Admin "Home" (/college) also covers its event pages; everything else matches by prefix.
  // Admin "Home" (/college) also covers its event pages. "/" and "/events" match exactly, because
  // event pages (/events/…) are reached from Home as often as from "All events".
  const active =
    pathname === href ||
    (href === "/college"
      ? pathname.startsWith("/college/events")
      : href !== "/" && href !== "/events" && pathname.startsWith(href));
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "whitespace-nowrap rounded-md px-3 py-2 text-[15px] font-semibold text-ink-soft hover:text-ink",
        active && "text-ink underline decoration-marigold decoration-[3px] underline-offset-[10px]",
      )}
    >
      {children}
    </Link>
  );
}

function Logo() {
  return (
    <Link href="/" className="mr-4 flex items-center gap-2 font-display text-xl font-extrabold tracking-tight">
      <span aria-hidden className="inline-block h-5 w-3 rounded-[3px] bg-marigold" />
      CampusPass
    </Link>
  );
}

/** Shown for a split second while the real header (which needs the URL) streams in. */
export function HeaderFallback() {
  return (
    <header className="border-b border-line bg-card">
      <div className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6">
        <Logo />
      </div>
    </header>
  );
}

export function SiteHeader() {
  const { status, user, isCollegeAdmin, isStudent, signOut } = useAuth();
  const router = useRouter();

  return (
    <header className="border-b border-line bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-2 px-4 py-2 sm:h-16 sm:flex-nowrap sm:py-0 sm:px-6">
        <Logo />
        {/* on phones the nav gets its own row so nothing wraps mid-word */}
        <nav className="order-last -ml-3 flex w-full items-center gap-1 overflow-x-auto sm:order-none sm:ml-0 sm:w-auto" aria-label="Main">
          {isCollegeAdmin ? <NavLink href="/college">Home</NavLink> : <NavLink href="/">Home</NavLink>}
          <NavLink href="/events">All events</NavLink>
          {isStudent && <NavLink href="/my-tickets">My tickets</NavLink>}
          {isCollegeAdmin && <NavLink href="/college/scan">Scan tickets</NavLink>}
        </nav>
        <div className="ml-auto flex items-center gap-2 whitespace-nowrap">
          {status === "authenticated" && user ? (
            <>
              <span className="hidden text-sm text-ink-soft md:inline">{user.name}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await signOut();
                  router.push("/");
                }}
              >
                Log out
              </Button>
            </>
          ) : status === "anonymous" ? (
            <>
              <Link href="/auth" className={buttonClass({ variant: "ghost", size: "sm" })}>
                Log in
              </Link>
              <Link href="/auth?mode=signup" className={buttonClass({ variant: "accent", size: "sm" })}>
                Sign up
              </Link>
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}
