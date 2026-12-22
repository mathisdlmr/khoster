'use client';

import { type App, putVariableRequestSchema, secretKeySchema } from '@khoster/contracts';
import { PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Field } from '@/components/field';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/** Runtime variables of a Next.js app: plain values, applied to the running site on save. */
export function AppVariables({ app }: { app: App }) {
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
      apiJson<App>(`/api/apps/${app.id}/variables/${body.key}`, {
        method: 'PUT',
        json: { value: body.value },
      }),
    onSuccess: (next, body) => {
      saved(next, `${body.key} enregistrée`);
      setKey('');
      setValue('');
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (name: string) =>
      apiJson<App>(`/api/apps/${app.id}/variables/${name}`, { method: 'DELETE' }),
    onSuccess: (next, name) => saved(next, `${name} supprimée`),
    onError: (error) => toast.error(errorMessage(error)),
  });
  const entries = Object.entries(app.runtimeEnv).sort(([a], [b]) => a.localeCompare(b));

  return (
    <section className="grid content-start gap-3 rounded-xl border bg-card p-4">
      <h2>Variables</h2>
      <p className="text-[13px] text-muted-foreground">
        Lues par le serveur Next.js à son démarrage.{' '}
        {app.currentReleaseId && 'Le site en ligne redémarre avec elles dès l’enregistrement. '}
        Stockées en clair dans le dépôt GitOps : une valeur sensible va dans les secrets.
      </p>
      {entries.length > 0 && (
        <ul className="divide-y">
          {entries.map(([name, val]) => (
            <li key={name} className="flex items-center gap-2 py-2">
              <span className="font-mono text-[13px]">{name}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-muted-foreground">
                {val}
              </span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Modifier la variable ${name}`}
                onClick={() => {
                  setKey(name);
                  setValue(val);
                }}
              >
                <PencilSimpleIcon weight="fill" aria-hidden />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Supprimer la variable ${name}`}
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
          const v = putVariableRequestSchema.safeParse({ value });
          setErrors({ key: k.error?.issues[0]?.message, value: v.error?.issues[0]?.message });
          if (k.success && v.success) put.mutate({ key: k.data, value: v.data.value });
        }}
      >
        <Field
          id="variable-key"
          label="Nom"
          placeholder="API_URL"
          className="font-mono"
          value={key}
          error={errors.key}
          onChange={(event) => setKey(event.target.value)}
        />
        <Field
          id="variable-value"
          label="Valeur"
          autoComplete="off"
          className="font-mono"
          hint="Un nom déjà utilisé remplace l’ancienne valeur."
          value={value}
          error={errors.value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" size="sm" className="w-fit" disabled={put.isPending}>
          Enregistrer la variable
        </Button>
      </form>
    </section>
  );
}
