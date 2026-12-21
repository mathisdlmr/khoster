import type { Octokit } from '@octokit/rest';
import type { Repo } from '../github/github.service';

export type PutResult = 'created' | 'updated' | 'unchanged';

/**
 * Writes one file through the Contents API. Identical content is not committed again (jobs are
 * replayed). A concurrent change makes GitHub refuse the stale sha (409): the job fails and its
 * retry reads the file again.
 */
/** Deletes a file of the repo if it is there. Replayable: an absent file is no error. */
export async function deleteFile(
  octokit: Octokit,
  repo: Repo,
  path: string,
  message: string,
): Promise<'deleted' | 'absent'> {
  const sha = await octokit.rest.repos
    .getContent({ ...repo, path })
    .then(({ data }) => (Array.isArray(data) ? undefined : data.sha))
    .catch((error: { status?: number }) => {
      if (error.status === 404) return undefined;
      throw error;
    });
  if (!sha) return 'absent';
  await octokit.rest.repos.deleteFile({ ...repo, path, message, sha });
  return 'deleted';
}

export async function putFile(
  octokit: Octokit,
  repo: Repo,
  path: string,
  content: string,
  message: string,
): Promise<PutResult> {
  const current = await octokit.rest.repos
    .getContent({ ...repo, path })
    .then(({ data }) => (Array.isArray(data) || data.type !== 'file' ? undefined : data))
    .catch((error: { status?: number }) => {
      if (error.status === 404) return undefined;
      throw error;
    });
  if (current && Buffer.from(current.content, 'base64').toString('utf8') === content) {
    return 'unchanged';
  }
  await octokit.rest.repos.createOrUpdateFileContents({
    ...repo,
    path,
    message,
    content: Buffer.from(content, 'utf8').toString('base64'),
    sha: current?.sha,
  });
  return current ? 'updated' : 'created';
}
