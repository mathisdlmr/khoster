'use client';

import {
  type App,
  appHostname,
  appNameSchema,
  appSlugSchema,
  type AppType,
  appTypeSchema,
  envKeySchema,
  outputDirSchema,
  RESERVED_RUNTIME_KEYS,
} from '@khoster/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeftIcon } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { typeIcons, typeLabels } from '@/components/app-tile';
import { EnvFields } from '@/components/env-fields';
import { Field, FormError } from '@/components/field';
import { Button } from '@/components/ui/button';
import { ApiError, apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/session';

const typeHints: Record<AppType, string> = {
  STATIC: 'Des fichiers HTML, CSS et JS, avec un index.html.',
  REACT: 'Un projet Vite ou Create React App, construit en fichiers statiques.',
  NEXTJS: 'Un projet Next.js, servi par next start.',
};

// The env editor needs rows; the request wants a record (createAppRequestSchema).
const rows = z
  .array(z.object({ key: envKeySchema, value: z.string().max(4096) }))
  .max(50, '50 variables au plus')
  .refine((env) => new Set(env.map((e) => e.key)).size === env.length, {
    message: 'Chaque variable ne peut apparaître qu’une fois.',
  });
const formSchema = z.object({
  name: appNameSchema,
  slug: appSlugSchema,
  type: appTypeSchema,
  outputDir: z.union([z.literal(''), outputDirSchema]),
  env: rows,
  runtime: rows.refine((env) => !env.some((e) => RESERVED_RUNTIME_KEYS.includes(e.key)), {
    message: `Noms réservés par la plateforme : ${RESERVED_RUNTIME_KEYS.join(', ')}.`,
  }),
});
const record = (env: { key: string; value: string }[]) =>
  Object.fromEntries(env.map((e) => [e.key, e.value]));
type Form = z.infer<typeof formSchema>;

/** « Mon Portfolio ! » → « mon-portfolio » */
function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '')
    .slice(0, 30)
    .replace(/-+$/, '');
}

export default function NewAppPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: user } = useSession();
  const form = useForm<Form>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', slug: '', type: 'STATIC', outputDir: '', env: [], runtime: [] },
  });
  const { errors } = form.formState;
  const type = form.watch('type');
  const slug = form.watch('slug');

  const create = useMutation({
    mutationFn: (values: Form) =>
      apiJson<App>('/api/apps', {
        method: 'POST',
        json: {
          name: values.name,
          slug: values.slug,
          type: values.type,
          outputDir: values.type === 'REACT' && values.outputDir ? values.outputDir : null,
          buildEnv: record(values.env),
          runtimeEnv: values.type === 'NEXTJS' ? record(values.runtime) : {},
        },
      }),
    onSuccess: (app) => {
      void queryClient.invalidateQueries({ queryKey: ['apps'] });
      router.push(`/apps/${app.id}`);
    },
    onError: (error) => {
      if (error instanceof ApiError && ['APP_SLUG_TAKEN', 'HOSTNAME_TAKEN'].includes(error.code)) {
        form.setError('slug', { message: errorMessage(error) });
      } else {
        form.setError('root', { message: errorMessage(error) });
      }
    },
  });

  const nameField = form.register('name');
  return (
    <section className="mx-auto grid max-w-xl gap-5">
      <Link href="/" className="flex w-fit items-center gap-1.5 text-[13px] text-muted-foreground">
        <ArrowLeftIcon weight="fill" aria-hidden /> Mes apps
      </Link>
      <h1>Nouvelle app</h1>
      <form
        noValidate
        className="grid gap-4 rounded-xl border bg-card p-4"
        onSubmit={form.handleSubmit((values) => create.mutate(values))}
      >
        <FormError message={errors.root?.message} />
        <Field
          id="app-name"
          label="Nom"
          error={errors.name?.message}
          {...nameField}
          onChange={(event) => {
            void nameField.onChange(event);
            if (!form.formState.dirtyFields.slug)
              form.setValue('slug', slugify(event.target.value));
          }}
        />
        <Field
          id="app-slug"
          label="Adresse"
          hint={
            user && slug
              ? `Ton site sera sur ${appHostname(slug, user.slug)}. Elle ne pourra plus changer.`
              : 'Minuscules, chiffres et tirets. Elle ne pourra plus changer.'
          }
          error={errors.slug?.message}
          className="font-mono"
          {...form.register('slug')}
        />

        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-[13px] font-semibold">Type</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {appTypeSchema.options.map((option) => {
              const Icon = typeIcons[option];
              return (
                <label
                  key={option}
                  className={cn(
                    'grid cursor-pointer gap-1 rounded-[10px] border p-3 transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary',
                    type === option ? 'border-primary bg-muted' : 'hover:bg-muted',
                  )}
                >
                  <input
                    type="radio"
                    value={option}
                    className="sr-only"
                    {...form.register('type')}
                  />
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Icon weight="fill" aria-hidden className="size-[18px]" />
                    {typeLabels[option]}
                  </span>
                  <span className="text-[12.5px] text-muted-foreground">{typeHints[option]}</span>
                </label>
              );
            })}
          </div>
          <p className="text-[12.5px] text-muted-foreground">Le type ne pourra plus changer.</p>
        </fieldset>

        {type === 'REACT' && (
          <Field
            id="app-output"
            label="Dossier de sortie du build (facultatif)"
            hint="Par défaut dist, ou build avec react-scripts."
            placeholder="dist"
            error={errors.outputDir?.message}
            className="font-mono"
            {...form.register('outputDir')}
          />
        )}

        <EnvFields
          form={form}
          name="env"
          legend="Variables de build"
          placeholder="VITE_API_URL"
          hint="Lues au moment du build (par exemple VITE_API_URL). Elles finissent dans le code envoyé aux visiteurs : jamais de secret ici."
        />
        {type === 'NEXTJS' && (
          <EnvFields
            form={form}
            name="runtime"
            legend="Variables d’exécution"
            placeholder="API_URL"
            hint={`Lues par le serveur Next.js à chaque démarrage. Stockées en clair dans le dépôt GitOps : pas de secret pour l’instant. Noms réservés : ${RESERVED_RUNTIME_KEYS.join(', ')}.`}
          />
        )}

        <Button type="submit" className="w-fit" disabled={create.isPending}>
          Créer l&apos;app
        </Button>
      </form>
    </section>
  );
}
