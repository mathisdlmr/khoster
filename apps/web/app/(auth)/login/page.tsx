'use client';

import { type AuthResponse, type LoginRequest, loginRequestSchema } from '@khoster/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { Field, FormError } from '@/components/field';
import { Button } from '@/components/ui/button';
import { apiJson, startSession } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { safeNext } from '@/lib/redirect';
import { setSessionUser } from '@/lib/session';

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const form = useForm<LoginRequest>({ resolver: zodResolver(loginRequestSchema) });
  const login = useMutation({
    mutationFn: (body: LoginRequest) =>
      apiJson<AuthResponse>('/api/auth/login', { method: 'POST', json: body }),
    onSuccess: (session) => {
      startSession(session);
      setSessionUser(queryClient, session.user);
      router.replace(safeNext(new URLSearchParams(window.location.search).get('next')));
    },
  });
  const { errors } = form.formState;

  return (
    <>
      <h1>Connexion</h1>
      <form
        className="grid gap-4"
        noValidate
        onSubmit={form.handleSubmit((body) => login.mutate(body))}
      >
        <FormError message={login.isError ? errorMessage(login.error) : undefined} />
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...form.register('email')}
        />
        <Field
          id="password"
          label="Mot de passe"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...form.register('password')}
        />
        <Button type="submit" disabled={login.isPending}>
          Se connecter
        </Button>
      </form>
      <Link href="/forgot-password" className="text-[13px]">
        Mot de passe oublié ?
      </Link>
    </>
  );
}
