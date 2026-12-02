"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { studentSignupSchema, type AuthResponse, type CollegeSummary } from "@campuspass/shared";
import { AuthShell } from "@/components/auth-shell";
import { Button, Field, Input, Notice, Select } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

type In = z.input<typeof studentSignupSchema>;
type Out = z.output<typeof studentSignupSchema>;

export default function StudentSignupPage() {
  const { signIn } = useAuth();
  const router = useRouter();
  const colleges = useQuery({ queryKey: ["colleges"], queryFn: () => api<{ items: CollegeSummary[] }>("/colleges") });

  const form = useForm<In, unknown, Out>({
    resolver: zodResolver(studentSignupSchema),
    defaultValues: { collegeId: null },
  });

  const signup = useMutation({
    mutationFn: (values: Out) => api<AuthResponse>("/auth/student-signup", { method: "POST", body: values }),
    onSuccess: (auth) => {
      signIn(auth);
      router.push("/");
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        if (err.code === "EMAIL_TAKEN") form.setError("email", { message: err.message });
        for (const [path, message] of Object.entries(err.fieldErrors)) form.setError(path as keyof In, { message });
      }
    },
  });

  const { errors } = form.formState;
  return (
    <AuthShell
      title="Create your student account"
      intro="Use your college email address to also see events open only to your college."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-ink underline">
            Log in
          </Link>
        </>
      }
    >
      <form className="space-y-5" noValidate onSubmit={form.handleSubmit((v) => signup.mutate(v))}>
        {signup.isError && !(signup.error instanceof ApiError && signup.error.code === "EMAIL_TAKEN") && (
          <Notice tone="error">{signup.error.message}</Notice>
        )}
        <Field label="Full name" htmlFor="name" error={errors.name?.message}>
          <Input id="name" autoComplete="name" aria-invalid={!!errors.name} {...form.register("name")} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email?.message} hint="Your QR tickets are sent here.">
          <Input id="email" type="email" autoComplete="email" placeholder="you@yourcollege.edu" aria-invalid={!!errors.email} {...form.register("email")} />
        </Field>
        <Field label="College" htmlFor="collegeId" error={errors.collegeId?.message}>
          <Select
            id="collegeId"
            {...form.register("collegeId", { setValueAs: (v: string) => (v ? v : null) })}
          >
            <option value="">My college isn&apos;t listed</option>
            {colleges.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}, {c.city}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message} hint="At least 8 characters, with a letter and a number.">
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
        </Field>
        <Button type="submit" variant="accent" className="w-full" loading={signup.isPending}>
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}
