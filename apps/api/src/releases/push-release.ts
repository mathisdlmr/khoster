import type { Octokit } from '@octokit/rest';
import { readFile } from 'node:fs/promises';
import type { Repo } from '../github/github.service';
import { projectPath } from './unzip';

/** Text files up to this size go inline in the tree: no createBlob call each (5000 requests/hour). */
const INLINE_MAX_BYTES = 100 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });

/**
 * Each binary file costs a createBlob call, and GitHub allows about 500 content creations an hour
 * for the whole platform: a zip of 10,000 tiny binaries would block every tenant for an hour.
 */
export const MAX_BINARY_FILES = 300;

/** How many files of the project would go through createBlob. */
export async function binaryFileCount(dir: string, files: string[]): Promise<number> {
  let count = 0;
  for (const file of files) {
    if (inlineText(await readFile(projectPath(dir, file))) === undefined) count++;
  }
  return count;
}

function inlineText(content: Buffer): string | undefined {
  if (content.length > INLINE_MAX_BYTES || content.includes(0)) return undefined;
  try {
    return utf8.decode(content);
  } catch {
    return undefined;
  }
}

export interface PushRelease {
  tenant: string;
  app: string;
  number: number;
  /** Unzipped project and its files (relative POSIX paths). */
  dir: string;
  files: string[];
  /** Written as tenants/<tenant>/<app>/khoster.json. */
  khosterJson: object;
  prTitle: string;
  prBody: string;
}

export interface PushedRelease {
  branch: string;
  prNumber: number;
  prUrl: string;
  headSha: string;
}

type TreeEntry = {
  path: string;
  mode: '100644';
  type: 'blob';
  content?: string;
  sha?: string | null;
};

/** Paths (relative to the folder) of the version of the app on main, if any. */
async function filesOnMain(octokit: Octokit, repo: Repo, mainSha: string, folder: string) {
  try {
    const { data } = await octokit.rest.git.getTree({
      ...repo,
      tree_sha: `${mainSha}:${folder}`,
      recursive: 'true',
    });
    if (data.truncated) throw new Error(`Tree of ${folder} truncated by GitHub`);
    return data.tree.filter((item) => item.type === 'blob').map((item) => item.path!);
  } catch (error) {
    if ((error as { status?: number }).status === 404) return [];
    throw error;
  }
}

/**
 * One commit on a release branch that replaces tenants/<tenant>/<app>/ entirely, and its PR. A
 * single createTree: base tree of main, new files (text inline, binaries as blobs) and `sha: null`
 * entries for the files of the previous version that are gone. Replaying it moves the branch to an
 * equivalent commit and reuses the open PR.
 */
export async function pushRelease(
  octokit: Octokit,
  repo: Repo,
  input: PushRelease,
): Promise<PushedRelease> {
  const folder = `tenants/${input.tenant}/${input.app}`;
  const { data: ref } = await octokit.rest.git.getRef({ ...repo, ref: 'heads/main' });
  const mainSha = ref.object.sha;
  const { data: mainCommit } = await octokit.rest.git.getCommit({ ...repo, commit_sha: mainSha });

  const tree: TreeEntry[] = [];
  for (const file of input.files) {
    const content = await readFile(projectPath(input.dir, file));
    const text = inlineText(content);
    const path = `${folder}/${file}`;
    if (text !== undefined) {
      tree.push({ path, mode: '100644', type: 'blob', content: text });
    } else {
      const { data: blob } = await octokit.rest.git.createBlob({
        ...repo,
        content: content.toString('base64'),
        encoding: 'base64',
      });
      tree.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
    }
  }
  tree.push({
    path: `${folder}/khoster.json`,
    mode: '100644',
    type: 'blob',
    content: `${JSON.stringify(input.khosterJson, null, 2)}\n`,
  });
  const kept = new Set([...input.files, 'khoster.json']);
  for (const old of await filesOnMain(octokit, repo, mainSha, folder)) {
    if (!kept.has(old))
      tree.push({ path: `${folder}/${old}`, mode: '100644', type: 'blob', sha: null });
  }

  const { data: newTree } = await octokit.rest.git.createTree({
    ...repo,
    base_tree: mainCommit.tree.sha,
    tree,
  });
  const { data: commit } = await octokit.rest.git.createCommit({
    ...repo,
    message: input.prTitle,
    tree: newTree.sha,
    parents: [mainSha],
  });

  const branch = `release/${input.tenant}/${input.app}/${input.number}`;
  await octokit.rest.git
    .createRef({ ...repo, ref: `refs/heads/${branch}`, sha: commit.sha })
    .catch(async (error: { status?: number }) => {
      if (error.status !== 422) throw error; // 422: the branch exists (replayed job)
      await octokit.rest.git.updateRef({
        ...repo,
        ref: `heads/${branch}`,
        sha: commit.sha,
        force: true,
      });
    });

  const { data: open } = await octokit.rest.pulls.list({
    ...repo,
    head: `${repo.owner}:${branch}`,
    state: 'open',
  });
  const pr =
    open[0] ??
    (
      await octokit.rest.pulls.create({
        ...repo,
        title: input.prTitle,
        head: branch,
        base: 'main',
        body: input.prBody,
      })
    ).data;
  return { branch, prNumber: pr.number, prUrl: pr.html_url, headSha: commit.sha };
}

/** Closes the PR of a cancelled release with a comment and deletes its branch. Idempotent. */
export async function closeRelease(
  octokit: Octokit,
  repo: Repo,
  prNumber: number,
  branch: string | null,
  comment: string,
): Promise<void> {
  const { data: pr } = await octokit.rest.pulls.get({ ...repo, pull_number: prNumber });
  if (pr.state === 'open') {
    await octokit.rest.issues.createComment({ ...repo, issue_number: prNumber, body: comment });
    await octokit.rest.pulls.update({ ...repo, pull_number: prNumber, state: 'closed' });
  }
  if (branch && !pr.merged) {
    await octokit.rest.git
      .deleteRef({ ...repo, ref: `heads/${branch}` })
      .catch((error: { status?: number }) => {
        if (error.status !== 422 && error.status !== 404) throw error; // already gone
      });
  }
}

export interface MergeRelease {
  prNumber: number;
  /** The commit that was built: GitHub refuses the merge if the branch moved since. */
  headSha: string;
  branch: string | null;
  tag: string;
  title: string;
}

/**
 * Squash-merges the PR of an approved release, tags the merge commit and deletes the branch.
 * Idempotent: a PR already merged (a replay, or merged by hand) goes on to the tag.
 * Returns the merge commit.
 */
export async function mergeRelease(
  octokit: Octokit,
  repo: Repo,
  input: MergeRelease,
): Promise<string> {
  const { data: pr } = await octokit.rest.pulls.get({ ...repo, pull_number: input.prNumber });
  let sha: string;
  if (pr.merged) {
    // Merged with commits pushed after the build: the image would not match the merged code.
    if (pr.head.sha !== input.headSha) {
      throw new Error(
        `PR #${input.prNumber} was merged at ${pr.head.sha}, not at the built commit ${input.headSha}`,
      );
    }
    sha = pr.merge_commit_sha!;
  } else {
    if (pr.state !== 'open') throw new Error(`PR #${input.prNumber} is closed without merge`);
    const { data } = await octokit.rest.pulls.merge({
      ...repo,
      pull_number: input.prNumber,
      merge_method: 'squash',
      sha: input.headSha,
      commit_title: input.title,
    });
    sha = data.sha;
  }

  await octokit.rest.git
    .createRef({ ...repo, ref: `refs/tags/${input.tag}`, sha })
    .catch(async (error: { status?: number }) => {
      if (error.status !== 422) throw error;
      // Already there (a replay): fine if it points at this merge.
      const { data } = await octokit.rest.git.getRef({ ...repo, ref: `tags/${input.tag}` });
      if (data.object.sha !== sha) {
        throw new Error(`Tag ${input.tag} exists on ${data.object.sha}, not on the merge ${sha}`);
      }
    });

  if (input.branch) {
    await octokit.rest.git
      .deleteRef({ ...repo, ref: `heads/${input.branch}` })
      .catch((error: { status?: number }) => {
        if (error.status !== 422 && error.status !== 404) throw error; // already gone
      });
  }
  return sha;
}
