import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config';

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Asks ArgoCD to compare a tenant's Application with khoster-gitops now, instead of at its next
 * poll (3 min): the role behind the token can only `get` the Applications of khoster-tenants.
 */
@Injectable()
export class ArgoCdService {
  private readonly logger = new Logger(ArgoCdService.name);

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  /** Never throws: without a refresh, ArgoCD still syncs at its next poll. */
  async refreshTenant(tenant: string): Promise<void> {
    const { ARGOCD_URL, ARGOCD_TOKEN } = this.config;
    if (!ARGOCD_URL) return;
    const application = `tenant-${tenant}`;
    try {
      const res = await fetch(`${ARGOCD_URL}/api/v1/applications/${application}?refresh=normal`, {
        headers: { Authorization: `Bearer ${ARGOCD_TOKEN ?? ''}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      // 404 or 403 alike for an Application the ApplicationSet has not created yet.
      if (!res.ok) {
        this.logger.warn(
          { application, status: res.status },
          `ArgoCD refresh of ${application} refused (HTTP ${res.status}), it will sync at its next poll`,
        );
      }
    } catch (err) {
      this.logger.warn({ err, application }, `ArgoCD refresh of ${application} failed`);
    }
  }
}

@Global()
@Module({ providers: [ArgoCdService], exports: [ArgoCdService] })
export class ArgoCdModule {}
