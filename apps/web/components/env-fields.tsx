'use client';

import { PlusIcon, TrashIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import {
  type ArrayPath,
  type FieldArray,
  type FieldErrors,
  type FieldValues,
  type Path,
  type UseFormReturn,
  useFieldArray,
} from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Row = { key: string; value: string };
type RowError = { key?: { message?: string } };
type ListError = { message?: string; root?: { message?: string } } & Record<number, RowError>;

/** Key/value rows of an app's variables (build or runtime), inside a react-hook-form form. */
export function EnvFields<F extends FieldValues>({
  form,
  name,
  legend,
  hint,
  placeholder,
}: {
  form: UseFormReturn<F>;
  name: ArrayPath<F>;
  legend: string;
  hint: ReactNode;
  placeholder: string;
}) {
  const rows = useFieldArray({ control: form.control, name });
  const errors = (form.formState.errors as FieldErrors<Record<string, Row[]>>)[name] as
    ListError | undefined;
  const listError = errors?.message ?? errors?.root?.message;
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-[13px] font-semibold">{legend}</legend>
      <p className="text-[12.5px] text-muted-foreground">{hint}</p>
      {rows.fields.map((field, i) => {
        const keyError = errors?.[i]?.key?.message;
        return (
          <div key={field.id} className="grid grid-cols-[1fr_1fr_auto] items-start gap-2">
            <div className="grid gap-1">
              <Input
                aria-label={`${legend} : nom ${i + 1}`}
                placeholder={placeholder}
                className="font-mono"
                aria-invalid={keyError ? true : undefined}
                {...form.register(`${name}.${i}.key` as Path<F>)}
              />
              {keyError && <p className="text-[12.5px] font-semibold text-err">{keyError}</p>}
            </div>
            <Input
              aria-label={`${legend} : valeur ${i + 1}`}
              placeholder="…"
              className="font-mono"
              {...form.register(`${name}.${i}.value` as Path<F>)}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`${legend} : retirer ${i + 1}`}
              onClick={() => rows.remove(i)}
            >
              <TrashIcon weight="fill" aria-hidden />
            </Button>
          </div>
        );
      })}
      {listError && <p className="text-[12.5px] font-semibold text-err">{listError}</p>}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="w-fit"
        onClick={() => rows.append({ key: '', value: '' } as FieldArray<F, ArrayPath<F>>)}
      >
        <PlusIcon weight="fill" aria-hidden /> Ajouter une variable
      </Button>
    </fieldset>
  );
}
