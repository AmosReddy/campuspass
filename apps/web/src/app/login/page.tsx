"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { loginSchema, type AuthResponse } from "@campuspass/shared";
import { AuthShell, safeNext } from "@/components/auth-shell";
import { Button, Field, Input, Notice } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

function LoginForm() {
  const { signIn } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const form = useForm<z.input<typeof loginSchema>, unknown, z.output<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
  });

  const login = useMutation({
    mutationFn: (values: z.output<typeof loginSchema>) => api<AuthResponse>("/auth/login", { method: "POST", body: values }),
    onSuccess: (auth) => {
      signIn(auth);
      const isAdmin = auth.user.roles.some((r) => r.role === "COLLEGE_ADMIN");
      router.push(safeNext(params.get("next"), isAdmin ? "/college" : "/"));
    },
  });

  const { errors } = form.formState;
  return (
    <form className="space-y-5" noValidate onSubmit={form.handleSubmit((v) => login.mutate(v))}>
      {login.isError && <Notice tone="error">{login.error.message}</Notice>}
      <Field label="Email" htmlFor="email" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password?.message}>
        <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...form.register("password")} />
      </Field>
      <Button type="submit" className="w-full" loading={login.isPending}>
        Log in
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthShell
      title="Log in"
      footer={
        <>
          New here?{" "}
          <Link href="/signup" className="font-semibold text-ink underline">
            Create a student account
          </Link>{" "}
          or{" "}
          <Link href="/college/signup" className="font-semibold text-ink underline">
            register your college
          </Link>
          .
        </>
      }
    >
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}
