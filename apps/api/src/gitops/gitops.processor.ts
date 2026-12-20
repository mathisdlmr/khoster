import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { GitHubService } from '../github/github.service';
import { PrismaService } from '../prisma/prisma.service';
import { LoggedWorkerHost } from '../queue';
import { type CreateTenantJob, GITOPS_QUEUE } from './gitops.queue';
import { putFile } from './repo-files';
import { tenantManifest, tenantPath } from './tenant-manifest';

// ponytail: concurrency 1 holds with a single worker replica; several replicas would need a lock.
@Processor(GITOPS_QUEUE, { concurrency: 1 })
export class GitopsProcessor extends LoggedWorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly github: GitHubService,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (job.name === 'create-tenant') return this.createTenant(job.data as CreateTenantJob);
    throw new Error(`Unknown job ${job.name}`);
  }

  protected describe(job: Job) {
    return { userId: (job.data as Partial<CreateTenantJob>).userId };
  }

  /** The Tenant CR, from which the operator creates tenant-<slug> (ArgoCD ApplicationSet). */
  private async createTenant({ userId }: CreateTenantJob): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      this.logger.warn({ userId }, 'create-tenant: user no longer exists, nothing to do');
      return;
    }
    const result = await putFile(
      this.github.octokit,
      this.github.gitops,
      tenantPath(user.slug),
      tenantManifest(user.slug, user.displayName),
      `chore(tenants): write tenant ${user.slug}`,
    );
    this.logger.log({ userId, result }, `Tenant ${user.slug}: ${result}`);
  }
}
