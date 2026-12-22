'use client';

import { type Quota, quotaSchema, type QuotaUsage } from '@khoster/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Field } from '@/components/field';
import { Button } from '@/components/ui/button';
import { apiJson } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const fields: { key: keyof Quota; label: string; hint: string }[] = [
  {
    key: 'maxApps',
    label: 'Apps au maximum',
    hint: 'Pods : une app de plus, pour les mises à jour.',
  },
  { key: 'requestsCpuMillis', label: 'CPU réservé (mCPU)', hint: '50 mCPU par app.' },
  { key: 'requestsMemoryMi', label: 'Mémoire réservée (Mo)', hint: '128 Mo par app.' },
  { key: 'limitsMemoryMi', label: 'Mémoire maximale (Mo)', hint: '256 Mo par app.' },
];

/** Admin: the quota of one user. Saving rewrites its Tenant (applied by ArgoCD and the operator). */
export function QuotaForm({ userId, quota }: { userId: string; quota: Quota }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<keyof Quota, string>>(
    () =>
      Object.fromEntries(fields.map(({ key }) => [key, String(quota[key])])) as Record<
        keyof Quota,
        string
      >,
  );
  const [errors, setErrors] = useState<Partial<Record<keyof Quota, string>>>({});
  const save = useMutation({
    mutationFn: (body: Quota) =>
      apiJson<QuotaUsage>(`/api/users/${userId}/quota`, { method: 'PUT', json: body }),
    onSuccess: (usage) => {
      toast.success('Quota enregistré, appliqué dans une minute environ');
      queryClient.setQueryData(['users', userId, 'quota'], usage);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <form
      noValidate
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = quotaSchema.safeParse(
          Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])),
        );
        setErrors(
          Object.fromEntries(
            (parsed.error?.issues ?? []).map((issue) => [issue.path[0], issue.message]),
          ),
        );
        if (parsed.success) save.mutate(parsed.data);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(({ key, label, hint }) => (
          <Field
            key={key}
            id={`quota-${key}`}
            label={label}
            hint={hint}
            type="number"
            inputMode="numeric"
            min={1}
            value={values[key]}
            error={errors[key]}
            onChange={(event) => setValues((v) => ({ ...v, [key]: event.target.value }))}
          />
        ))}
      </div>
      <Button type="submit" size="sm" className="w-fit" disabled={save.isPending}>
        Enregistrer le quota
      </Button>
    </form>
  );
}
