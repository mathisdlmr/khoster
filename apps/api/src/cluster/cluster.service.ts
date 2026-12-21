import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { CONFIG, type Config } from '../config';
import type { AppCr } from '../releases/deployment';

const SA_DIR = '/var/run/secrets/kubernetes.io/serviceaccount';

/**
 * Read-only view of the cluster, through the API server with the pod's ServiceAccount. The API
 * never writes to the cluster: desired state goes to khoster-gitops.
 */
@Injectable()
export class ClusterService {
  private readonly logger = new Logger(ClusterService.name);

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  /** Every host served by an Ingress of the cluster. Empty when cluster checks are off (dev, tests). */
  async ingressHosts(): Promise<Set<string>> {
    if (!this.config.CLUSTER_CHECKS) return new Set();
    const list = await this.get<{ items: { spec?: { rules?: { host?: string }[] } }[] }>(
      '/apis/networking.k8s.io/v1/ingresses',
    );
    return new Set(list.items.flatMap((i) => i.spec?.rules?.map((r) => r.host ?? '') ?? []));
  }

  /** An App CR, undefined if it does not exist (not synced by ArgoCD yet). */
  async getApp(namespace: string, name: string): Promise<AppCr | undefined> {
    return this.get<AppCr>(
      `/apis/khoster.mdlmr.fr/v1alpha1/namespaces/${namespace}/apps/${name}`,
      true,
    );
  }

  private get<T>(path: string): Promise<T>;
  private get<T>(path: string, optional: true): Promise<T | undefined>;
  private async get<T>(path: string, optional = false): Promise<T | undefined> {
    // The token is re-read on each call: projected ServiceAccount tokens are rotated.
    const [token, ca] = await Promise.all([
      readFile(`${SA_DIR}/token`, 'utf8'),
      readFile(`${SA_DIR}/ca.crt`),
    ]);
    const host = process.env.KUBERNETES_SERVICE_HOST;
    const port = process.env.KUBERNETES_SERVICE_PORT ?? '443';
    return new Promise<T | undefined>((resolve, reject) => {
      const req = request(
        { host, port, path, ca, headers: { Authorization: `Bearer ${token}` }, timeout: 5_000 },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => (body += chunk));
          res.on('end', () => {
            if (res.statusCode === 200) return resolve(JSON.parse(body) as T);
            if (res.statusCode === 404 && optional) return resolve(undefined);
            this.logger.error({ path, status: res.statusCode }, 'Kubernetes API request failed');
            reject(new Error(`Kubernetes API ${path}: HTTP ${res.statusCode}`));
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error(`Kubernetes API ${path}: timeout`)));
      req.on('error', (err) => {
        this.logger.error({ path, err }, 'Kubernetes API request failed');
        reject(err);
      });
      req.end();
    });
  }
}

@Global()
@Module({ providers: [ClusterService], exports: [ClusterService] })
export class ClusterModule {}
