'use client';

import { resetPasswordRequestSchema } from '@khoster/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { Field, FormError } from '@/components/field';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const formSchema = resetPasswordRequestSchema.omit({ token: true });
type Form = { password: string };

export default function ResetPasswordPage() {
  const { token } = useParams<{ token: string }>();
  const form = useForm<Form>({ resolver: zodResolver(formSchema) });
  const reset = useMutation({
    mutationFn: ({ password }: Form) =>
      apiJson<void>('/api/auth/reset-password', { method: 'POST', json: { token, password } }),
  });

  if (reset.isSuccess) {
    return (
      <>
        <h1>Mot de passe changé</h1>
        <p role="status">
          Tes autres sessions ont été fermées. Tu peux te connecter avec ton nouveau mot de passe.
        </p>
        <Button asChild>
          <Link href="/login" className="text-primary-foreground hover:no-underline">
            Se connecter
          </Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <h1>Nouveau mot de passe</h1>
      <form
        className="grid gap-4"
        noValidate
        onSubmit={form.handleSubmit((body) => reset.mutate(body))}
      >
        <FormError message={reset.isError ? errorMessage(reset.error) : undefined} />
        <Field
          id="password"
          label="Nouveau mot de passe"
          type="password"
          autoComplete="new-password"
          hint="12 caractères minimum."
          error={form.formState.errors.password?.message}
          {...form.register('password')}
        />
        <Button type="submit" disabled={reset.isPending}>
          Changer le mot de passe
        </Button>
      </form>
    </>
  );
}
