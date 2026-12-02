"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import {
  collegeSignupSchema,
  loginSchema,
  studentSignupSchema,
  type AuthResponse,
  type CollegeSummary,
} from "@campuspass/shared";
import { Button, cn, Field, Input, Notice, Select, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

/** Only allow same-site relative redirects after login (no open-redirect to other sites). */
function safeNext(next: string | null, fallback: string): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

type Mode = "login" | "signup";
type AccountType = "student" | "institute";

/** Where each kind of account lands after logging in. */
function homeFor(auth: AuthResponse) {
  return auth.user.roles.some((r) => r.role === "COLLEGE_ADMIN") ? "/college" : "/";
}

export function AuthForms() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { status, isCollegeAdmin } = useAuth();
  const mode: Mode = params.get("mode") === "signup" ? "signup" : "login";
  const type: AccountType = params.get("type") === "institute" ? "institute" : "student";

  // Already logged in (or just logged in)? Go on to where they wanted to be.
  useEffect(() => {
    if (status === "authenticated") router.replace(safeNext(params.get("next"), isCollegeAdmin ? "/college" : "/"));
  }, [status, isCollegeAdmin, router, params]);

  function go(next: { mode?: Mode; type?: AccountType }) {
    const q = new URLSearchParams(params);
    if (next.mode) q.set("mode", next.mode);
    if (next.type) q.set("type", next.type);
    if (q.get("mode") === "login") q.delete("type");
    router.replace(`${pathname}?${q}`, { scroll: false });
  }

  if (status !== "anonymous") return <Spinner />;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-extrabold sm:text-4xl">{mode === "login" ? "Welcome back" : "Create your account"}</h1>

      <div role="tablist" aria-label="Log in or sign up" className="grid grid-cols-2 rounded-xl bg-ink/5 p-1">
        {(["login", "signup"] as const).map((m) => (
          <button
            key={m}
            role="tab"
            aria-selected={mode === m}
            onClick={() => go({ mode: m })}
            className={cn(
              "rounded-lg py-2.5 font-semibold transition-colors",
              mode === m ? "bg-card text-ink shadow-[0_1px_0_var(--color-line)]" : "text-ink-soft hover:text-ink",
            )}
          >
            {m === "login" ? "Log in" : "Sign up"}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-line bg-card p-6 sm:p-7">
        {mode === "login" ? (
          <LoginForm />
        ) : (
          <div className="space-y-6">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">I am signing up as</legend>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["student", "Student"],
                    ["institute", "Institute admin"],
                  ] as const
                ).map(([value, label]) => (
                  <label
                    key={value}
                    className={cn(
                      "flex cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-[15px] font-semibold",
                      type === value ? "border-ink bg-ink text-white" : "border-line text-ink-soft hover:border-ink",
                    )}
                  >
                    <input
                      type="radio"
                      name="account-type"
                      value={value}
                      checked={type === value}
                      onChange={() => go({ type: value })}
                      className="sr-only"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            {type === "student" ? <StudentSignupForm /> : <InstituteSignupForm />}
          </div>
        )}
      </div>
    </div>
  );
}

/** Shared: after any successful login/sign-up, store the session and go to the right home page. */
function useFinish() {
  const { signIn } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  return (auth: AuthResponse) => {
    signIn(auth);
    router.replace(safeNext(params.get("next"), homeFor(auth)));
  };
}

function LoginForm() {
  const finish = useFinish();
  const form = useForm<z.input<typeof loginSchema>, unknown, z.output<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
  });
  const login = useMutation({
    mutationFn: (v: z.output<typeof loginSchema>) => api<AuthResponse>("/auth/login", { method: "POST", body: v }),
    onSuccess: finish,
  });
  const { errors } = form.formState;

  return (
    <form className="space-y-5" noValidate onSubmit={form.handleSubmit((v) => login.mutate(v))}>
      {login.isError && <Notice tone="error">{login.error.message}</Notice>}
      <Field label="Email" htmlFor="login-email" error={errors.email?.message}>
        <Input id="login-email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
      </Field>
      <Field label="Password" htmlFor="login-password" error={errors.password?.message}>
        <Input
          id="login-password"
          type="password"
          autoComplete="current-password"
          aria-invalid={!!errors.password}
          {...form.register("password")}
        />
      </Field>
      <Button type="submit" className="w-full" loading={login.isPending}>
        Log in
      </Button>
    </form>
  );
}

const NOT_LISTED = "";

function StudentSignupForm() {
  const finish = useFinish();
  const colleges = useQuery({ queryKey: ["colleges"], queryFn: () => api<{ items: CollegeSummary[] }>("/colleges") });
  type In = z.input<typeof studentSignupSchema>;
  const form = useForm<In, unknown, z.output<typeof studentSignupSchema>>({
    resolver: zodResolver(studentSignupSchema),
    defaultValues: { collegeId: null },
  });
  const collegeId = useWatch({ control: form.control, name: "collegeId" });

  const signup = useMutation({
    mutationFn: (v: z.output<typeof studentSignupSchema>) =>
      api<AuthResponse>("/auth/student-signup", {
        method: "POST",
        // only send the typed name when the college isn't in the list
        body: { ...v, collegeName: v.collegeId ? undefined : v.collegeName },
      }),
    onSuccess: finish,
    onError: (err) => {
      if (!(err instanceof ApiError)) return;
      if (err.code === "EMAIL_TAKEN") form.setError("email", { message: err.message });
      for (const [path, message] of Object.entries(err.fieldErrors)) form.setError(path as keyof In, { message });
    },
  });
  const { errors } = form.formState;
  const handled = signup.error instanceof ApiError && ["EMAIL_TAKEN", "VALIDATION_FAILED"].includes(signup.error.code);

  return (
    <form className="space-y-5" noValidate onSubmit={form.handleSubmit((v) => signup.mutate(v))}>
      {signup.isError && !handled && <Notice tone="error">{signup.error.message}</Notice>}
      <Field label="Full name" htmlFor="s-name" error={errors.name?.message}>
        <Input id="s-name" autoComplete="name" aria-invalid={!!errors.name} {...form.register("name")} />
      </Field>
      <Field label="College" htmlFor="s-college" error={collegeId ? errors.collegeId?.message : undefined}>
        <Select id="s-college" {...form.register("collegeId", { setValueAs: (v: string) => (v === NOT_LISTED ? null : v) })}>
          <option value={NOT_LISTED}>My college isn&apos;t listed</option>
          {colleges.data?.items.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.city ? `, ${c.city}` : ""}
            </option>
          ))}
        </Select>
      </Field>
      {!collegeId && (
        <Field label="College name" htmlFor="s-college-name" error={errors.collegeName?.message}>
          <Input id="s-college-name" aria-invalid={!!errors.collegeName} {...form.register("collegeName")} />
        </Field>
      )}
      <Field
        label="College email"
        htmlFor="s-email"
        error={errors.email?.message}
        hint="Use your college email address to also see events only for your college's students. Your QR tickets are sent here."
      >
        <Input
          id="s-email"
          type="email"
          autoComplete="email"
          placeholder="you@yourcollege.edu"
          aria-invalid={!!errors.email}
          {...form.register("email")}
        />
      </Field>
      <Field label="Create a password" htmlFor="s-password" error={errors.password?.message} hint="At least 8 characters, with a letter and a number.">
        <Input id="s-password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
      </Field>
      <Button type="submit" variant="accent" className="w-full" loading={signup.isPending}>
        Create student account
      </Button>
    </form>
  );
}

function InstituteSignupForm() {
  const finish = useFinish();
  type In = z.input<typeof collegeSignupSchema>;
  const form = useForm<In, unknown, z.output<typeof collegeSignupSchema>>({ resolver: zodResolver(collegeSignupSchema) });
  const email = useWatch({ control: form.control, name: "adminEmail" });
  const domain = email?.includes("@") ? email.split("@").pop()?.trim().toLowerCase() : "";

  const signup = useMutation({
    mutationFn: (v: z.output<typeof collegeSignupSchema>) => api<AuthResponse>("/auth/college-signup", { method: "POST", body: v }),
    onSuccess: finish,
    onError: (err) => {
      if (!(err instanceof ApiError)) return;
      if (err.code === "EMAIL_DOMAIN_TAKEN" || err.code === "EMAIL_TAKEN") form.setError("adminEmail", { message: err.message });
      for (const [path, message] of Object.entries(err.fieldErrors)) form.setError(path as keyof In, { message });
    },
  });
  const { errors } = form.formState;
  const handled =
    signup.error instanceof ApiError && ["EMAIL_DOMAIN_TAKEN", "EMAIL_TAKEN", "VALIDATION_FAILED"].includes(signup.error.code);

  return (
    <form className="space-y-5" noValidate onSubmit={form.handleSubmit((v) => signup.mutate(v))}>
      {signup.isError && !handled && <Notice tone="error">{signup.error.message}</Notice>}
      <Field label="Your name" htmlFor="i-name" error={errors.adminName?.message}>
        <Input id="i-name" autoComplete="name" aria-invalid={!!errors.adminName} {...form.register("adminName")} />
      </Field>
      <Field label="College name" htmlFor="i-college" error={errors.collegeName?.message}>
        <Input id="i-college" autoComplete="organization" aria-invalid={!!errors.collegeName} {...form.register("collegeName")} />
      </Field>
      <Field
        label="Official college email"
        htmlFor="i-email"
        error={errors.adminEmail?.message}
        hint={
          domain
            ? `Students who sign up with an @${domain} email will see your college-only events.`
            : "Your college's own email, not Gmail or Yahoo."
        }
      >
        <Input
          id="i-email"
          type="email"
          autoComplete="email"
          placeholder="events@yourcollege.edu"
          aria-invalid={!!errors.adminEmail}
          {...form.register("adminEmail")}
        />
      </Field>
      <Field label="Create a password" htmlFor="i-password" error={errors.password?.message} hint="At least 8 characters, with a letter and a number.">
        <Input id="i-password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
      </Field>
      <Button type="submit" variant="accent" className="w-full" loading={signup.isPending}>
        Register college
      </Button>
    </form>
  );
}
