'use client';

import {
  type AuthResponse,
  type InvitationDetails,
  registerRequestSchema,
} from '@khoster/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Field, FormError } from '@/components/field';
import { Button } from '@/components/ui/button';
import { ApiError, apiJson, startSession } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { setSessionUser } from '@/lib/session';

const formSchema = registerRequestSchema.omit({ token: true });
type Form = { displayName: string; slug: string; password: string };

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  // POST, token in the body: the API never sees it in a URL (pino-http logs URLs).
  const invitation = useQuery({
    queryKey: ['invitation', token],
    queryFn: () =>
      apiJson<InvitationDetails>('/api/auth/invitation', { method: 'POST', json: { token } }),
  });
  const form = useForm<Form>({ resolver: zodResolver(formSchema) });
  const register = useMutation({
    mutationFn: (body: Form) =>
      apiJson<AuthResponse>('/api/auth/register', { method: 'POST', json: { ...body, token } }),
    onSuccess: (session) => {
      startSession(session);
      setSessionUser(queryClient, session.user);
      router.replace('/');
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'SLUG_TAKEN')
        form.setError('slug', { message: errorMessage(error) });
    },
  });

  const suggestedSlug = invitation.data?.suggestedSlug;
  useEffect(() => {
    if (suggestedSlug) form.setValue('slug', suggestedSlug);
  }, [suggestedSlug, form]);

  if (invitation.isPending) return <p role="status">Chargement de l&apos;invitation…</p>;
  if (invitation.isError) {
    return (
      <>
        <h1>Invitation invalide</h1>
        <FormError message={errorMessage(invitation.error)} />
      </>
    );
  }

  const { errors } = form.formState;
  const slugTaken = register.error instanceof ApiError && register.error.code === 'SLUG_TAKEN';
  return (
    <>
      <div className="grid gap-1">
        <h1>Bienvenue sur Khoster</h1>
        <p className="text-muted-foreground">
          Crée ton compte pour{' '}
          <span className="font-mono text-foreground">{invitation.data.email}</span>.
        </p>
      </div>
      <form
        className="grid gap-4"
        noValidate
        onSubmit={form.handleSubmit((body) => register.mutate(body))}
      >
        <FormError
          message={register.isError && !slugTaken ? errorMessage(register.error) : undefined}
        />
        <Field
          id="displayName"
          label="Ton prénom"
          autoComplete="given-name"
          error={errors.displayName?.message}
          {...form.register('displayName')}
        />
        <Field
          id="slug"
          label="Identifiant"
          autoComplete="username"
          className="font-mono"
          hint="Il apparaît dans l'adresse de tes sites : monsite-identifiant.mdlmr.fr"
          error={errors.slug?.message}
          {...form.register('slug')}
        />
        <Field
          id="password"
          label="Mot de passe"
          type="password"
          autoComplete="new-password"
          hint="12 caractères minimum."
          error={errors.password?.message}
          {...form.register('password')}
        />
        <Button type="submit" disabled={register.isPending}>
          Créer mon compte
        </Button>
      </form>
    </>
  );
}
