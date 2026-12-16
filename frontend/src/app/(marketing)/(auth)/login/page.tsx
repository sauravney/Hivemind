"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { loginRequestSchema } from "@hivemind/contracts";
import { Button, TextField } from "@/components/ui";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { TwoFactorStep } from "@/components/auth/two-factor-step";
import { FormError } from "@/components/form-error";
import { useLogin } from "@/hooks/use-auth";
import { applyApiError } from "@/lib/form-errors";

export default function LoginPage() {
  const [challengeToken, setChallengeToken] = useState<string | null>(null);

  if (challengeToken) {
    return (
      <TwoFactorStep challengeToken={challengeToken} onExpired={() => setChallengeToken(null)} />
    );
  }

  return (
    <>
      <h1 className="text-[1.65rem] leading-tight font-semibold tracking-tight">
        Log in to Hivemind
      </h1>
      <p className="text-muted mt-2">Welcome back. Pick up where your team left off.</p>
      <PasswordForm onTwoFactor={setChallengeToken} />

      <p className="text-muted mt-8">
        New to Hivemind?{" "}
        <Link href="/signup" className="text-accent font-medium underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}

function PasswordForm({ onTwoFactor }: { onTwoFactor: (token: string) => void }) {
  const login = useLogin();
  const form = useForm({
    resolver: zodResolver(loginRequestSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const result = await login.mutateAsync(values);
      if ("challengeToken" in result) onTwoFactor(result.challengeToken);
    } catch (error) {
      applyApiError(error, form.setError, ["email", "password"]);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="mt-8 flex flex-col gap-5">
      <FormError message={errors.root?.server?.message} />
      <TextField
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        error={errors.email?.message}
        {...form.register("email")}
      />
      <div className="flex flex-col gap-1.5">
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...form.register("password")}
        />
        <Link
          href="/forgot-password"
          className="text-accent w-fit text-sm font-medium underline-offset-4 hover:underline"
        >
          Forgot password?
        </Link>
      </div>
      <Button type="submit" loading={isSubmitting} className="mt-1">
        Log in
      </Button>
    </form>
  );
}
