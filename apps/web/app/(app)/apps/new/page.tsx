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
} from '@khoster/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeftIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cn } from 'cn';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFieldArray, useForm } from 'react-hook-form';
import { z } from 'zod';
import { typeIcons, typeLabels } from '@/components/app-tile';
import { Field, FormError } from '@/components/field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError, apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { useSession } from '@/lib/session';

const typeHints: Record<AppType, string> = {
  STATIC: 'Des fichiers HTML, CSS et JS, avec un index.html.',
  REACT: 'Un projet Vite ou Create React App, construit en fichiers statiques.',
  NEXTJS: 'Un projet Next.js, servi par next start.',
};

// The env editor needs rows; the request wants a record (createAppRequestSchema).
const formSchema = z
  .object({
    name: appNameSchema,
    slug: appSlugSchema,
    type: appTypeSchema,
    outputDir: z.union([z.literal(''), outputDirSchema]),
    env: z.array(z.object({ key: envKeySchema, value: z.string().max(4096) })).max(50),
  })
  .refine((form) => new Set(form.env.map((e) => e.key)).size === form.env.length, {
    path: ['env'],
    message: 'Chaque variable ne peut apparaître qu’une fois.',
  });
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
    defaultValues: { name: '', slug: '', type: 'STATIC', outputDir: '', env: [] },
  });
  const env = useFieldArray({ control: form.control, name: 'env' });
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
          buildEnv: Object.fromEntries(values.env.map((e) => [e.key, e.value])),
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

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[13px] font-semibold">Variables de build</legend>
          <p className="text-[12.5px] text-muted-foreground">
            Lues au moment du build (par exemple VITE_API_URL). Elles finissent dans le code envoyé
            aux visiteurs : jamais de secret ici.
          </p>
          {env.fields.map((field, i) => (
            <div key={field.id} className="grid grid-cols-[1fr_1fr_auto] items-start gap-2">
              <div className="grid gap-1">
                <Input
                  aria-label={`Nom de la variable ${i + 1}`}
                  placeholder="VITE_API_URL"
                  className="font-mono"
                  aria-invalid={errors.env?.[i]?.key ? true : undefined}
                  {...form.register(`env.${i}.key`)}
                />
                {errors.env?.[i]?.key && (
                  <p className="text-[12.5px] font-semibold text-err">
                    {errors.env[i]?.key?.message}
                  </p>
                )}
              </div>
              <Input
                aria-label={`Valeur de la variable ${i + 1}`}
                placeholder="https://…"
                className="font-mono"
                {...form.register(`env.${i}.value`)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Retirer la variable ${i + 1}`}
                onClick={() => env.remove(i)}
              >
                <TrashIcon weight="fill" aria-hidden />
              </Button>
            </div>
          ))}
          {(errors.env?.message ?? errors.env?.root?.message) && (
            <p className="text-[12.5px] font-semibold text-err">
              {errors.env?.message ?? errors.env?.root?.message}
            </p>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-fit"
            onClick={() => env.append({ key: '', value: '' })}
          >
            <PlusIcon weight="fill" aria-hidden /> Ajouter une variable
          </Button>
        </fieldset>

        <Button type="submit" className="w-fit" disabled={create.isPending}>
          Créer l&apos;app
        </Button>
      </form>
    </section>
  );
}
