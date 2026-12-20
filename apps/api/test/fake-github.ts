import type { Octokit } from '@octokit/rest';
import type { GitHubService, Repo } from '../src/github/github.service';

interface StoredFile {
  content: string;
  sha: string;
}

/**
 * In-memory stand-in for GitHubService: tests never call GitHub. It implements only the Octokit
 * calls the code uses, keeps files per repo and records every write in `calls`.
 */
export class FakeGitHub {
  readonly builds: Repo = { owner: 'acme', repo: 'khoster-builds' };
  readonly gitops: Repo = { owner: 'acme', repo: 'khoster-gitops' };
  readonly files = new Map<string, StoredFile>();
  readonly calls: { method: string; params: { [key: string]: unknown } }[] = [];
  private seq = 0;

  private key = (r: Repo, path: string) => `${r.owner}/${r.repo}/${path}`;

  /** Text content of a file, or undefined. */
  read(repo: Repo, path: string): string | undefined {
    return this.files.get(this.key(repo, path))?.content;
  }

  readonly octokit = {
    rest: {
      repos: {
        getContent: async (p: Repo & { path: string }) => {
          const file = this.files.get(this.key(p, p.path));
          if (!file) throw Object.assign(new Error('Not Found'), { status: 404 });
          return {
            data: {
              type: 'file',
              sha: file.sha,
              encoding: 'base64',
              content: Buffer.from(file.content).toString('base64'),
            },
          };
        },
        createOrUpdateFileContents: async (
          p: Repo & { path: string; content: string; message: string; sha?: string },
        ) => {
          this.calls.push({ method: 'createOrUpdateFileContents', params: { ...p } });
          const existing = this.files.get(this.key(p, p.path));
          if (existing?.sha !== p.sha) {
            throw Object.assign(new Error('sha mismatch'), { status: existing ? 409 : 422 });
          }
          const sha = `sha${++this.seq}`;
          this.files.set(this.key(p, p.path), {
            content: Buffer.from(p.content, 'base64').toString('utf8'),
            sha,
          });
          return { data: { content: { sha } } };
        },
      },
    },
  } as unknown as Octokit;

  asService(): GitHubService {
    return this as unknown as GitHubService;
  }
}
