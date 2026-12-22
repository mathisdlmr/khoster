import { createAppAuth } from '@octokit/auth-app';
import { Octokit } from '@octokit/rest';
import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { CONFIG, type Config } from '../config';
import { githubErrors, githubRateLimit } from '../metrics';

export interface Repo {
  owner: string;
  repo: string;
}

/** Every GitHub call gives up after this long: a stuck call would hold a job (and the gitops queue). */
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * The only GitHub client: the khoster App, authenticated as its installation. @octokit/auth-app
 * caches the installation token until it expires. Tests replace this provider with a fake
 * (test/fake-github.ts): they never call GitHub.
 */
@Injectable()
export class GitHubService {
  private readonly logger = new Logger(GitHubService.name);
  private client?: Octokit;
  readonly builds: Repo;
  readonly gitops: Repo;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    this.builds = { owner: config.GITHUB_OWNER, repo: config.GITHUB_BUILDS_REPO };
    this.gitops = { owner: config.GITHUB_OWNER, repo: config.GITHUB_GITOPS_REPO };
  }

  get octokit(): Octokit {
    this.client ??= this.createClient();
    return this.client;
  }

  private createClient(): Octokit {
    const { GITHUB_APP_ID, GITHUB_INSTALLATION_ID, GITHUB_PRIVATE_KEY } = this.config;
    if (!GITHUB_APP_ID || !GITHUB_INSTALLATION_ID || !GITHUB_PRIVATE_KEY) {
      throw new Error(
        'GitHub App not configured (GITHUB_APP_ID, GITHUB_INSTALLATION_ID, GITHUB_PRIVATE_KEY)',
      );
    }
    const octokit = new Octokit({
      authStrategy: createAppAuth,
      auth: {
        appId: GITHUB_APP_ID,
        installationId: GITHUB_INSTALLATION_ID,
        privateKey: GITHUB_PRIVATE_KEY.replaceAll('\\n', '\n'),
      },
      request: {
        fetch: (url: string, init: RequestInit) =>
          fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
      },
      log: {
        debug: () => undefined,
        info: () => undefined,
        warn: (message: string) => this.logger.warn(message),
        // Octokit logs every failed request here, expected ones included (a 404 on a path that
        // does not exist yet). The caller decides: LoggedWorkerHost logs a job's final failure.
        error: (message: string) => this.logger.warn(message),
      },
    });
    // The installation token allows 5000 requests per hour: keep an eye on what is left.
    octokit.hook.after('request', (response) => {
      const remaining = Number(response.headers['x-ratelimit-remaining']);
      if (Number.isFinite(remaining)) githubRateLimit.set(remaining);
      if (remaining < 500) this.logger.warn({ remaining }, 'GitHub rate limit running low');
    });
    octokit.hook.error('request', (error) => {
      githubErrors.inc({ status: String((error as { status?: number }).status ?? 0) });
      throw error;
    });
    return octokit;
  }
}

@Global()
@Module({ providers: [GitHubService], exports: [GitHubService] })
export class GitHubModule {}
