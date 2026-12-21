import type { Octokit } from '@octokit/rest';
import type { GitHubService, Repo } from '../src/github/github.service';

interface StoredFile {
  content: string;
  sha: string;
}

const notFound = () => Object.assign(new Error('Not Found'), { status: 404 });
const unprocessable = (message: string) => Object.assign(new Error(message), { status: 422 });

/** A repo seen through the Git Data API: blobs, flat trees (full path → blob sha), commits, refs. */
class FakeRepo {
  readonly blobs = new Map<string, Buffer>();
  readonly trees = new Map<string, Map<string, string>>();
  readonly commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  readonly refs = new Map<string, string>();
  readonly pulls: {
    number: number;
    title: string;
    head: string;
    body: string;
    state: 'open' | 'closed';
    merged: boolean;
    /** Set on merge: the squash commit on main, and the head it was made from. */
    merge_commit_sha: string | null;
    mergedHead?: string;
    html_url: string;
    comments: string[];
  }[] = [];

  constructor(
    readonly name: Repo,
    private readonly nextSha: () => string,
  ) {
    const tree = this.nextSha();
    this.trees.set(tree, new Map());
    const commit = this.nextSha();
    this.commits.set(commit, { tree, parents: [], message: 'init' });
    this.refs.set('heads/main', commit);
  }

  blob(content: Buffer): string {
    const sha = this.nextSha();
    this.blobs.set(sha, content);
    return sha;
  }

  /** Text files of a branch, by full path. */
  files(branch: string): Map<string, string> {
    const commit = this.refs.get(`heads/${branch}`);
    if (!commit) throw new Error(`No branch ${branch}`);
    const tree = this.trees.get(this.commits.get(commit)!.tree)!;
    return new Map([...tree].map(([path, sha]) => [path, this.blobs.get(sha)!.toString('utf8')]));
  }

  /** Commits `files` on main directly (the state left by a previous approved release). */
  seedMain(files: Record<string, string>): void {
    const base = this.trees.get(this.commits.get(this.refs.get('heads/main')!)!.tree)!;
    const tree = new Map(base);
    for (const [path, content] of Object.entries(files))
      tree.set(path, this.blob(Buffer.from(content)));
    const treeSha = this.nextSha();
    this.trees.set(treeSha, tree);
    const commit = this.nextSha();
    this.commits.set(commit, {
      tree: treeSha,
      parents: [this.refs.get('heads/main')!],
      message: 'seed',
    });
    this.refs.set('heads/main', commit);
  }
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
  /** Build artifacts by run id: the zip holding digest.txt. */
  readonly artifacts = new Map<number, Buffer>();
  /** Workflow runs by head sha, most recent first (listWorkflowRuns). */
  readonly runs = new Map<
    string,
    { id: number; status: string; conclusion: string | null; html_url: string }[]
  >();
  private seq = 0;
  /** Git object ids, apart from the Contents API shas (sha1, sha2...) that tests assert. */
  private gitSeq = 0;
  private readonly repos = new Map<string, FakeRepo>();

  constructor() {
    for (const r of [this.builds, this.gitops]) {
      this.repos.set(`${r.owner}/${r.repo}`, new FakeRepo(r, () => `git${++this.gitSeq}`));
    }
  }

  /** Git state of a repo (branches, PRs) for the Git Data calls. */
  repo(r: Repo): FakeRepo {
    const repo = this.repos.get(`${r.owner}/${r.repo}`);
    if (!repo) throw notFound();
    return repo;
  }

  private record(method: string, params: object) {
    this.calls.push({ method, params: { ...params } });
  }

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
        deleteFile: async (p: Repo & { path: string; message: string; sha: string }) => {
          this.calls.push({ method: 'deleteFile', params: { ...p } });
          const existing = this.files.get(this.key(p, p.path));
          if (!existing) throw notFound();
          if (existing.sha !== p.sha)
            throw Object.assign(new Error('sha mismatch'), { status: 409 });
          this.files.delete(this.key(p, p.path));
          return { data: {} };
        },
      },
      git: {
        getRef: async (p: Repo & { ref: string }) => {
          const sha = this.repo(p).refs.get(p.ref);
          if (!sha) throw notFound();
          return { data: { object: { sha } } };
        },
        getCommit: async (p: Repo & { commit_sha: string }) => {
          const commit = this.repo(p).commits.get(p.commit_sha);
          if (!commit) throw notFound();
          return { data: { sha: p.commit_sha, tree: { sha: commit.tree } } };
        },
        /** Only the "<commit>:<folder>" form, recursive. */
        getTree: async (p: Repo & { tree_sha: string }) => {
          const repo = this.repo(p);
          const [commitSha, folder] = p.tree_sha.split(':') as [string, string];
          const tree = repo.trees.get(repo.commits.get(commitSha)?.tree ?? '');
          if (!tree) throw notFound();
          const items = [...tree.keys()]
            .filter((path) => path.startsWith(`${folder}/`))
            .map((path) => ({ path: path.slice(folder.length + 1), type: 'blob' }));
          if (items.length === 0) throw notFound();
          return { data: { truncated: false, tree: items } };
        },
        createBlob: async (p: Repo & { content: string; encoding: string }) => {
          this.record('git.createBlob', { size: p.content.length });
          return { data: { sha: this.repo(p).blob(Buffer.from(p.content, 'base64')) } };
        },
        createTree: async (
          p: Repo & {
            base_tree: string;
            tree: { path: string; content?: string; sha?: string | null }[];
          },
        ) => {
          this.record('git.createTree', p);
          const repo = this.repo(p);
          const base = repo.trees.get(p.base_tree);
          if (!base) throw unprocessable('base_tree not found');
          const tree = new Map(base);
          const paths = p.tree.map((entry) => entry.path);
          if (new Set(paths).size !== paths.length) throw unprocessable('duplicate entry in tree');
          if (paths.some((path) => path.split('/').some((part) => part.toLowerCase() === '.git'))) {
            throw unprocessable('invalid path component .git');
          }
          for (const entry of p.tree) {
            if (entry.sha === null) {
              if (!tree.delete(entry.path))
                throw unprocessable(`cannot delete missing ${entry.path}`);
            } else if (entry.content !== undefined) {
              tree.set(entry.path, repo.blob(Buffer.from(entry.content, 'utf8')));
            } else {
              if (!repo.blobs.has(entry.sha!)) throw unprocessable('blob not found');
              tree.set(entry.path, entry.sha!);
            }
          }
          const sha = `git${++this.gitSeq}`;
          repo.trees.set(sha, tree);
          return { data: { sha } };
        },
        createCommit: async (p: Repo & { message: string; tree: string; parents: string[] }) => {
          const sha = `git${++this.gitSeq}`;
          this.repo(p).commits.set(sha, { tree: p.tree, parents: p.parents, message: p.message });
          return { data: { sha } };
        },
        createRef: async (p: Repo & { ref: string; sha: string }) => {
          this.record('git.createRef', p);
          const repo = this.repo(p);
          const ref = p.ref.replace(/^refs\//, '');
          if (repo.refs.has(ref)) throw unprocessable('Reference already exists');
          repo.refs.set(ref, p.sha);
          return { data: {} };
        },
        updateRef: async (p: Repo & { ref: string; sha: string; force?: boolean }) => {
          this.record('git.updateRef', p);
          const repo = this.repo(p);
          if (!repo.refs.has(p.ref)) throw unprocessable('Reference does not exist');
          repo.refs.set(p.ref, p.sha);
          return { data: {} };
        },
        deleteRef: async (p: Repo & { ref: string }) => {
          this.record('git.deleteRef', p);
          if (!this.repo(p).refs.delete(p.ref)) throw unprocessable('Reference does not exist');
          return { data: {} };
        },
      },
      pulls: {
        list: async (p: Repo & { head: string; state: string }) => {
          const branch = p.head.split(':')[1];
          return {
            data: this.repo(p).pulls.filter((pr) => pr.head === branch && pr.state === p.state),
          };
        },
        create: async (p: Repo & { title: string; head: string; base: string; body: string }) => {
          this.record('pulls.create', p);
          const repo = this.repo(p);
          if (!repo.refs.has(`heads/${p.head}`)) throw unprocessable('head not found');
          const number = repo.pulls.length + 1;
          const pr = {
            number,
            title: p.title,
            head: p.head,
            body: p.body,
            state: 'open' as const,
            merged: false,
            merge_commit_sha: null,
            html_url: `https://github.com/${p.owner}/${p.repo}/pull/${number}`,
            comments: [],
          };
          repo.pulls.push(pr);
          return { data: pr };
        },
        /** As GitHub: `head` is an object whose sha follows the branch until the merge. */
        get: async (p: Repo & { pull_number: number }) => {
          const repo = this.repo(p);
          const pr = repo.pulls.find((x) => x.number === p.pull_number);
          if (!pr) throw notFound();
          const sha = pr.mergedHead ?? repo.refs.get(`heads/${pr.head}`) ?? null;
          return { data: { ...pr, head: { ref: pr.head, sha } } };
        },
        /** Squash: one commit on main with the tree of the branch (based on main in the tests). */
        merge: async (
          p: Repo & {
            pull_number: number;
            merge_method: string;
            sha?: string;
            commit_title?: string;
          },
        ) => {
          this.record('pulls.merge', p);
          const repo = this.repo(p);
          const pr = repo.pulls.find((x) => x.number === p.pull_number);
          if (!pr) throw notFound();
          if (pr.state !== 'open')
            throw Object.assign(new Error('Pull Request is not mergeable'), { status: 405 });
          const head = repo.refs.get(`heads/${pr.head}`)!;
          if (p.sha && p.sha !== head)
            throw Object.assign(new Error('Head branch was modified'), { status: 409 });
          const sha = `git${++this.gitSeq}`;
          repo.commits.set(sha, {
            tree: repo.commits.get(head)!.tree,
            parents: [repo.refs.get('heads/main')!],
            message: p.commit_title ?? pr.title,
          });
          repo.refs.set('heads/main', sha);
          Object.assign(pr, {
            state: 'closed',
            merged: true,
            merge_commit_sha: sha,
            mergedHead: head,
          });
          return { data: { sha, merged: true } };
        },
        update: async (p: Repo & { pull_number: number; state: 'open' | 'closed' }) => {
          this.record('pulls.update', p);
          const pr = this.repo(p).pulls.find((x) => x.number === p.pull_number);
          if (!pr) throw notFound();
          pr.state = p.state;
          return { data: pr };
        },
      },
      actions: {
        listWorkflowRuns: async (p: Repo & { workflow_id: string; head_sha: string }) => {
          this.repo(p);
          const runs = this.runs.get(p.head_sha) ?? [];
          return { data: { total_count: runs.length, workflow_runs: runs } };
        },
        listWorkflowRunArtifacts: async (p: Repo & { run_id: number; name?: string }) => {
          this.repo(p);
          const found = this.artifacts.has(p.run_id);
          return {
            data: { artifacts: found ? [{ id: p.run_id, name: 'digest', expired: false }] : [] },
          };
        },
        downloadArtifact: async (p: Repo & { artifact_id: number; archive_format: string }) => {
          const zip = this.artifacts.get(p.artifact_id);
          if (!zip) throw notFound();
          return { data: zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) };
        },
      },
      issues: {
        createComment: async (p: Repo & { issue_number: number; body: string }) => {
          this.record('issues.createComment', p);
          const pr = this.repo(p).pulls.find((x) => x.number === p.issue_number);
          if (!pr) throw notFound();
          pr.comments.push(p.body);
          return { data: {} };
        },
      },
    },
  } as unknown as Octokit;

  asService(): GitHubService {
    return this as unknown as GitHubService;
  }
}
