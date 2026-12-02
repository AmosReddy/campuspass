"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import type { z } from "zod";
import { collegeSignupSchema, type AuthResponse } from "@campuspass/shared";
import { AuthShell } from "@/components/auth-shell";
import { Button, Field, Input, Notice } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type In = z.input<typeof collegeSignupSchema>;
type Out = z.output<typeof collegeSignupSchema>;

export default function CollegeSignupPage() {
  const { signIn } = useAuth();
  const router = useRouter();
  const form = useForm<In, unknown, Out>({ resolver: zodResolver(collegeSignupSchema) });

  const signup = useMutation({
    mutationFn: (values: Out) => api<AuthResponse>("/auth/college-signup", { method: "POST", body: values }),
    onSuccess: (auth) => {
      signIn(auth);
      router.push("/college");
    },
    onError: (err) => {
      if (!(err instanceof ApiError)) return;
      if (err.code === "EMAIL_DOMAIN_TAKEN") form.setError("emailDomain", { message: err.message });
      if (err.code === "EMAIL_TAKEN") form.setError("adminEmail", { message: err.message });
      for (const [path, message] of Object.entries(err.fieldErrors)) form.setError(path as keyof In, { message });
    },
  });

  const { errors } = form.formState;
  const domain = useWatch({ control: form.control, name: "emailDomain" });
  const handled = signup.error instanceof ApiError && ["EMAIL_DOMAIN_TAKEN", "EMAIL_TAKEN", "VALIDATION_FAILED"].includes(signup.error.code);

  return (
    <AuthShell
      title="Register your college"
      intro="Your college account publishes events and scans tickets at the gate."
      footer={
        <>
          Already registered?{" "}
          <Link href="/login" className="font-semibold text-ink underline">
            Log in
          </Link>
        </>
      }
    >
      <form className="space-y-5" noValidate onSubmit={form.handleSubmit((v) => signup.mutate(v))}>
        {signup.isError && !handled && <Notice tone="error">{signup.error.message}</Notice>}
        <fieldset className="space-y-5">
          <legend className="mb-1 font-display text-lg font-bold">College</legend>
          <Field label="College name" htmlFor="collegeName" error={errors.collegeName?.message}>
            <Input id="collegeName" aria-invalid={!!errors.collegeName} {...form.register("collegeName")} />
          </Field>
          <Field label="Address" htmlFor="address" error={errors.address?.message}>
            <Input id="address" autoComplete="street-address" aria-invalid={!!errors.address} {...form.register("address")} />
          </Field>
          <Field label="City" htmlFor="city" error={errors.city?.message}>
            <Input id="city" autoComplete="address-level2" aria-invalid={!!errors.city} {...form.register("city")} />
          </Field>
          <Field
            label="Official email domain"
            htmlFor="emailDomain"
            error={errors.emailDomain?.message}
            hint="Students with an email on this domain can see your college-only events."
          >
            <Input id="emailDomain" placeholder="vit.ac.in" aria-invalid={!!errors.emailDomain} {...form.register("emailDomain")} />
          </Field>
        </fieldset>
        <fieldset className="space-y-5 border-t border-line pt-5">
          <legend className="mb-1 font-display text-lg font-bold">Your admin account</legend>
          <Field label="Your name" htmlFor="adminName" error={errors.adminName?.message}>
            <Input id="adminName" autoComplete="name" aria-invalid={!!errors.adminName} {...form.register("adminName")} />
          </Field>
          <Field
            label="Your college email"
            htmlFor="adminEmail"
            error={errors.adminEmail?.message}
            hint={domain ? `Must end with @${domain}` : undefined}
          >
            <Input id="adminEmail" type="email" autoComplete="email" aria-invalid={!!errors.adminEmail} {...form.register("adminEmail")} />
          </Field>
          <Field label="Password" htmlFor="password" error={errors.password?.message} hint="At least 8 characters, with a letter and a number.">
            <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
          </Field>
        </fieldset>
        <Button type="submit" variant="accent" className="w-full" loading={signup.isPending}>
          Register college
        </Button>
      </form>
    </AuthShell>
  );
}
