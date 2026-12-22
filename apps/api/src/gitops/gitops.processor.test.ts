import type { Job } from 'bullmq';
import { describe, expect, it } from 'vitest';
import type { ArgoCdService } from '../argocd/argocd.service';
import { FakeGitHub } from '../../test/fake-github';
import type { PrismaService } from '../prisma/prisma.service';
import { GitopsProcessor } from './gitops.processor';

const defaults = {
  quotaMaxApps: 4,
  quotaRequestsCpuMillis: 250,
  quotaRequestsMemoryMi: 640,
  quotaLimitsMemoryMi: 1280,
};

function setup(
  users: Record<string, { slug: string; displayName: string } & Partial<typeof defaults>>,
) {
  const github = new FakeGitHub();
  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        users[where.id] ? { ...defaults, ...users[where.id] } : null,
    },
  } as unknown as PrismaService;
  const processor = new GitopsProcessor(prisma, github.asService(), {
    refreshTenant: async () => {},
  } as unknown as ArgoCdService);
  const run = (userId: string) =>
    processor.process({ id: '1', name: 'create-tenant', data: { userId } } as Job);
  return { github, run, users };
}

describe('create-tenant', () => {
  it('writes tenants/<slug>/tenant.yaml in the gitops repo', async () => {
    const { github, run } = setup({ u1: { slug: 'alice', displayName: 'Alice' } });
    await run('u1');
    expect(github.read(github.gitops, 'tenants/alice/tenant.yaml')).toBe(
      `apiVersion: khoster.mdlmr.fr/v1alpha1
kind: Tenant
metadata:
  name: alice
  annotations:
    argocd.argoproj.io/sync-wave: "-1" # the namespace must exist before the Apps
spec:
  displayName: "Alice"
  quota:
    requestsCpu: 250m
    requestsMemory: 640Mi
    limitsMemory: 1280Mi
    pods: 5
`,
    );
  });

  it("writes the user's quota, with one pod of headroom over the apps", async () => {
    const { github, run } = setup({
      u1: {
        slug: 'bob',
        displayName: 'Bob',
        quotaMaxApps: 6,
        quotaRequestsCpuMillis: 400,
        quotaRequestsMemoryMi: 1024,
        quotaLimitsMemoryMi: 2048,
      },
    });
    await run('u1');
    expect(github.read(github.gitops, 'tenants/bob/tenant.yaml')).toContain(
      '  quota:\n    requestsCpu: 400m\n    requestsMemory: 1024Mi\n    limitsMemory: 2048Mi\n    pods: 7\n',
    );
  });

  it('does not commit again when the file is unchanged, updates it when it differs', async () => {
    const { github, run, users } = setup({ u1: { slug: 'alice', displayName: 'Alice' } });
    await run('u1');
    await run('u1');
    expect(github.calls).toHaveLength(1);
    users.u1!.displayName = 'Alice Doe';
    await run('u1');
    expect(github.calls).toHaveLength(2);
    expect(github.calls[1]!.params.sha).toBe('sha1');
  });

  it('keeps a hostile display name inside its YAML value', async () => {
    const { github, run } = setup({ u1: { slug: 'eve', displayName: 'Eve"\nspec:\n  quota: {}' } });
    await run('u1');
    const yaml = github.read(github.gitops, 'tenants/eve/tenant.yaml')!;
    expect(yaml).toContain('displayName: "Eve\\"\\nspec:\\n  quota: {}"');
    expect(yaml.match(/^spec:/gm)).toHaveLength(1);
  });

  it('does nothing for a user that no longer exists', async () => {
    const { github, run } = setup({});
    await run('gone');
    expect(github.calls).toHaveLength(0);
  });
});
