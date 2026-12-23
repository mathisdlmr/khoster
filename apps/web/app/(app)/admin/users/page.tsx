'use client';

import {
  type AdminUser,
  type CreateInvitationRequest,
  createInvitationRequestSchema,
  type Invitation,
} from '@khoster/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircleIcon, ProhibitIcon, ShieldStarIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Chip } from '@/components/chip';
import { Field } from '@/components/field';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/session';

const date = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 content-start gap-3.5 panel p-[18px]">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function InviteForm() {
  const queryClient = useQueryClient();
  const form = useForm<CreateInvitationRequest>({
    resolver: zodResolver(createInvitationRequestSchema),
  });
  const invite = useMutation({
    mutationFn: (body: CreateInvitationRequest) =>
      apiJson<Invitation>('/api/invitations', { method: 'POST', json: body }),
    onSuccess: (invitation) => {
      toast.success(`Invitation envoyée à ${invitation.email}`);
      form.reset();
      void queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (error) => form.setError('email', { message: errorMessage(error) }),
  });
  return (
    <form
      className="flex items-start gap-2"
      noValidate
      onSubmit={form.handleSubmit((body) => invite.mutate(body))}
    >
      <div className="flex-1">
        <Field
          id="invite-email"
          label="Email de la personne à inviter"
          type="email"
          error={form.formState.errors.email?.message}
          {...form.register('email')}
        />
      </div>
      <Button type="submit" className="mt-[26px]" disabled={invite.isPending}>
        Inviter
      </Button>
    </form>
  );
}

function Invitations() {
  const queryClient = useQueryClient();
  const invitations = useQuery({
    queryKey: ['invitations'],
    queryFn: () => apiJson<Invitation[]>('/api/invitations'),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => apiJson<void>(`/api/invitations/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Invitation révoquée');
      void queryClient.invalidateQueries({ queryKey: ['invitations'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (invitations.isError) return <p className="text-err">{errorMessage(invitations.error)}</p>;
  if (!invitations.data) return null;
  if (invitations.data.length === 0)
    return <p className="text-muted-foreground">Aucune invitation en attente.</p>;
  return (
    <ul className="divide-y">
      {invitations.data.map((invitation) => (
        <li key={invitation.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
          <span className="min-w-48 flex-1 font-mono text-sm [overflow-wrap:anywhere]">
            {invitation.email}
          </span>
          <span className="text-sm text-muted-foreground">
            expire le {date.format(new Date(invitation.expiresAt))}
          </span>
          <Button
            size="sm"
            variant="destructive"
            disabled={revoke.isPending}
            onClick={() => revoke.mutate(invitation.id)}
            aria-label={`Révoquer l'invitation de ${invitation.email}`}
          >
            Révoquer
          </Button>
        </li>
      ))}
    </ul>
  );
}

function Users({ me }: { me: string }) {
  const queryClient = useQueryClient();
  const users = useQuery({
    queryKey: ['users'],
    queryFn: () => apiJson<AdminUser[]>('/api/users'),
  });
  const setStatus = useMutation({
    mutationFn: ({ user, action }: { user: AdminUser; action: 'disable' | 'enable' }) =>
      apiJson<AdminUser>(`/api/users/${user.id}/${action}`, { method: 'POST' }),
    onSuccess: (user) => {
      toast.success(
        `${user.displayName} est ${user.status === 'ACTIVE' ? 'réactivé·e' : 'désactivé·e'}`,
      );
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  // Two clicks: the first arms the button of that account only.
  const [armed, setArmed] = useState<string>();
  const remove = useMutation({
    mutationFn: (user: AdminUser) => apiJson<void>(`/api/users/${user.id}`, { method: 'DELETE' }),
    onSuccess: (_, user) => {
      toast.success(`Le compte de ${user.displayName} est en cours de suppression`);
      setArmed(undefined);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (users.isError) return <p className="text-err">{errorMessage(users.error)}</p>;
  if (!users.data) return null;
  return (
    <ul className="divide-y">
      {users.data.map((user) => {
        const active = user.status === 'ACTIVE';
        return (
          <li key={user.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <div className="grid min-w-48 flex-1">
              <Link href={`/admin/users/${user.id}`} className="w-fit font-semibold">
                {user.displayName}
              </Link>
              <span className="font-mono text-[13px] text-muted-foreground">
                {user.slug} · {user.email}
              </span>
            </div>
            {user.role === 'ADMIN' && (
              <Chip tone="info" icon={ShieldStarIcon}>
                Admin
              </Chip>
            )}
            {active ? (
              <Chip tone="ok" icon={CheckCircleIcon}>
                Actif
              </Chip>
            ) : (
              <Chip tone="err" icon={ProhibitIcon}>
                Désactivé
              </Chip>
            )}
            {user.id !== me && (
              <Button
                size="sm"
                variant={active ? 'destructive' : 'secondary'}
                disabled={setStatus.isPending}
                onClick={() => setStatus.mutate({ user, action: active ? 'disable' : 'enable' })}
                aria-label={`${active ? 'Désactiver' : 'Réactiver'} ${user.displayName}`}
              >
                {active ? 'Désactiver' : 'Réactiver'}
              </Button>
            )}
            {user.id !== me && user.role !== 'ADMIN' && (
              <Button
                size="sm"
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => (armed === user.id ? remove.mutate(user) : setArmed(user.id))}
                aria-label={`${armed === user.id ? 'Confirmer la suppression de' : 'Supprimer'} ${user.displayName}`}
              >
                {armed === user.id ? 'Confirmer la suppression' : 'Supprimer'}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function AdminUsersPage() {
  const { data: me } = useSession();
  if (me?.role !== 'ADMIN') return <p>Cette page est réservée à l&apos;admin.</p>;
  return (
    <>
      <h1>Utilisateurs</h1>
      <div className="grid gap-3 lg:grid-cols-[1fr_1.5fr]">
        <div className="grid grid-cols-1 content-start gap-3">
          <Box title="Inviter">
            <InviteForm />
          </Box>
          <Box title="Invitations en attente">
            <Invitations />
          </Box>
        </div>
        <Box title="Comptes">
          <Users me={me.id} />
        </Box>
      </div>
    </>
  );
}
