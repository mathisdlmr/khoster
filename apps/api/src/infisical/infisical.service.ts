import { Inject, Injectable, Logger, Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config';

const REQUEST_TIMEOUT_MS = 10_000;

export class InfisicalError extends Error {
  constructor(
    readonly status: number,
    operation: string,
  ) {
    super(`Infisical ${operation} failed (HTTP ${status})`);
  }
}

/**
 * Secret variables of the apps, in the khoster-tenants project (ADR 0016): `/<user>/<app>/<KEY>`.
 * Values pass through here during the request and nowhere else: never in a job, a log or an error.
 */
@Injectable()
export class InfisicalService {
  private readonly logger = new Logger(InfisicalService.name);
  private token?: { value: string; expiresAt: number };

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  /** Off until fully configured (dev, tests, identity not created yet): secrets cannot be set. */
  get enabled(): boolean {
    const { INFISICAL_URL, INFISICAL_CLIENT_ID, INFISICAL_CLIENT_SECRET, INFISICAL_PROJECT_ID } =
      this.config;
    return Boolean(
      INFISICAL_URL && INFISICAL_CLIENT_ID && INFISICAL_CLIENT_SECRET && INFISICAL_PROJECT_ID,
    );
  }

  /** Creates or replaces a secret, creating the folders of the app first (ESO needs them). */
  async putSecret(user: string, app: string, key: string, value: string): Promise<void> {
    await this.ensureFolder('/', user);
    await this.ensureFolder(`/${user}`, app);
    await this.call('PATCH', '/api/v4/secrets/batch', 'put secret', {
      ...this.scope(),
      secretPath: `/${user}/${app}`,
      mode: 'upsert',
      secrets: [{ secretKey: key, secretValue: value }],
    });
  }

  /** Deletes a secret. Already gone: done. */
  async deleteSecret(user: string, app: string, key: string): Promise<void> {
    await this.call(
      'DELETE',
      `/api/v4/secrets/${encodeURIComponent(key)}`,
      'delete secret',
      { ...this.scope(), secretPath: `/${user}/${app}` },
      [404],
    );
  }

  /** Deletes the folder of an app with its secrets. Already gone: done. */
  async deleteApp(user: string, app: string): Promise<void> {
    await this.call(
      'DELETE',
      `/api/v2/folders/${encodeURIComponent(app)}`,
      'delete app folder',
      { ...this.scope(), path: `/${user}`, forceDelete: true },
      [404],
    );
  }

  /** Deletes the folder of a user with all their apps' secrets. Already gone: done. */
  async deleteUser(user: string): Promise<void> {
    await this.call(
      'DELETE',
      `/api/v2/folders/${encodeURIComponent(user)}`,
      'delete user folder',
      { ...this.scope(), path: '/', forceDelete: true },
      [404],
    );
  }

  private async ensureFolder(path: string, name: string): Promise<void> {
    const query = new URLSearchParams({ ...this.scope(), path });
    const { folders } = (await this.call('GET', `/api/v2/folders?${query}`, 'list folders')) as {
      folders: { name: string }[];
    };
    if (folders.some((f) => f.name === name)) return;
    await this.call('POST', '/api/v2/folders', 'create folder', { ...this.scope(), path, name });
  }

  private scope() {
    return {
      projectId: this.config.INFISICAL_PROJECT_ID ?? '',
      environment: this.config.INFISICAL_ENVIRONMENT,
    };
  }

  private async call(
    method: string,
    path: string,
    operation: string,
    body?: object,
    tolerated: number[] = [],
  ): Promise<unknown> {
    const res = await fetch(`${this.config.INFISICAL_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.accessToken()}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.ok) return res.json();
    if (tolerated.includes(res.status)) return undefined;
    // The response body may echo the request: only the status is kept.
    throw new InfisicalError(res.status, operation);
  }

  /** Universal auth token, kept until a minute before it expires. */
  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now()) return this.token.value;
    const res = await fetch(`${this.config.INFISICAL_URL}/api/v1/auth/universal-auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        clientId: this.config.INFISICAL_CLIENT_ID,
        clientSecret: this.config.INFISICAL_CLIENT_SECRET,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new InfisicalError(res.status, 'login');
    const { accessToken, expiresIn } = (await res.json()) as {
      accessToken: string;
      expiresIn: number;
    };
    this.token = { value: accessToken, expiresAt: Date.now() + (expiresIn - 60) * 1000 };
    this.logger.log('Logged in to Infisical');
    return accessToken;
  }
}

@Module({ providers: [InfisicalService], exports: [InfisicalService] })
export class InfisicalModule {}
