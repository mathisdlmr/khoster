'use client';

import { type App, putSecretRequestSchema, secretKeySchema } from '@khoster/contracts';
import { KeyIcon, TrashIcon } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Field } from '@/components/field';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/** Secret variables of a Next.js app: names are shown, values are only ever sent (ADR 0016). */
export function AppSecrets({ app }: { app: App }) {
  const queryClient = useQueryClient();
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const [errors, setErrors] = useState<{ key?: string; value?: string }>({});
  const saved = (next: App, message: string) => {
    toast.success(message);
    queryClient.setQueryData(['apps', app.id], next);
  };
  const put = useMutation({
    mutationFn: (body: { key: string; value: string }) =>
      apiJson<App>(`/api/apps/${app.id}/secrets/${body.key}`, {
        method: 'PUT',
        json: { value: body.value },
      }),
    onSuccess: (next, body) => {
      saved(next, `${body.key} enregistré`);
      setKey('');
      setValue('');
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (name: string) =>
      apiJson<App>(`/api/apps/${app.id}/secrets/${name}`, { method: 'DELETE' }),
    onSuccess: (next, name) => saved(next, `${name} supprimé`),
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <h2>Secrets</h2>
      <p className="text-[13px] text-muted-foreground">
        Lus par le serveur Next.js, jamais affichés ni envoyés aux visiteurs. Une modification prend
        effet au prochain déploiement.
      </p>
      {app.secretKeys.length > 0 && (
        <ul className="divide-y">
          {app.secretKeys.map((name) => (
            <li key={name} className="flex items-center gap-2 py-2">
              <KeyIcon weight="fill" aria-hidden className="text-muted-foreground" />
              <span className="flex-1 font-mono text-[13px]">{name}</span>
              <span className="text-[12.5px] text-muted-foreground">••••••</span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Supprimer le secret ${name}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(name)}
              >
                <TrashIcon weight="fill" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        noValidate
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const k = secretKeySchema.safeParse(key);
          const v = putSecretRequestSchema.safeParse({ value });
          setErrors({ key: k.error?.issues[0]?.message, value: v.error?.issues[0]?.message });
          if (k.success && v.success) put.mutate({ key: k.data, value: v.data.value });
        }}
      >
        <Field
          id="secret-key"
          label="Nom"
          placeholder="DATABASE_URL"
          className="font-mono"
          value={key}
          error={errors.key}
          onChange={(event) => setKey(event.target.value)}
        />
        <Field
          id="secret-value"
          label="Valeur"
          type="password"
          autoComplete="off"
          hint="Un nom déjà utilisé remplace l’ancienne valeur."
          value={value}
          error={errors.value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" size="sm" className="w-fit" disabled={put.isPending}>
          Enregistrer le secret
        </Button>
      </form>
    </section>
  );
}
