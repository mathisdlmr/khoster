'use client';

import { type ForgotPasswordRequest, forgotPasswordRequestSchema } from '@khoster/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { Field, FormError } from '@/components/field';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

export default function ForgotPasswordPage() {
  const form = useForm<ForgotPasswordRequest>({
    resolver: zodResolver(forgotPasswordRequestSchema),
  });
  const request = useMutation({
    mutationFn: (body: ForgotPasswordRequest) =>
      apiJson<void>('/api/auth/forgot-password', { method: 'POST', json: body }),
  });

  return (
    <>
      <h1>Mot de passe oublié</h1>
      {request.isSuccess ? (
        // Same answer whether the account exists or not (05-security.md: no account enumeration).
        <p role="status">
          Si un compte existe pour cette adresse, tu vas recevoir un lien pour choisir un nouveau
          mot de passe.
        </p>
      ) : (
        <form
          className="grid gap-4"
          noValidate
          onSubmit={form.handleSubmit((body) => request.mutate(body))}
        >
          <FormError message={request.isError ? errorMessage(request.error) : undefined} />
          <Field
            id="email"
            label="Email"
            type="email"
            autoComplete="email"
            error={form.formState.errors.email?.message}
            {...form.register('email')}
          />
          <Button type="submit" disabled={request.isPending}>
            Recevoir un lien
          </Button>
        </form>
      )}
      <Link href="/login" className="text-[13px]">
        Retour à la connexion
      </Link>
    </>
  );
}
