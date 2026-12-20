import { AllContributorBotError, BranchNotFoundError } from './modules/errors.js';
import Repository from './modules/repository.js';

// How many branch names to try before giving up, such as add-contributors-2 to -10
const MAX_BRANCH_ATTEMPTS = 10;

/**
 * Pick the branch to work from: an open bot PR's branch, or a free shared branch.
 *
 * @param {object} params - Setup options.
 * @param {import('probot').Context} params.context - The Probot context for the webhook event.
 * @param {string} params.branchName - The branch to use when no bot PR is open.
 * @returns {Promise<{ repository: Repository, branchName: string }>} The repository, and the
 *   branch to commit to.
 */
export default async function setupRepository({ context, branchName }) {
  const repository = new Repository(context);

  const openBotPr = await repository.findOpenBotPullRequest();
  if (openBotPr) {
    context.log.debug(`Open bot PR on "${openBotPr.head.ref}", will add to it`);
    repository.setOpenPullRequest(openBotPr);
    return { repository, branchName: openBotPr.head.ref };
  }

  // Someone else may have a PR open on our branch name. The bot never commits to
  // a PR it didn't open, so it tries add-contributors-2, add-contributors-3, and so on.
  for (let attempt = 1; attempt <= MAX_BRANCH_ATTEMPTS; attempt += 1) {
    const candidate = attempt === 1 ? branchName : `${branchName}-${attempt}`;
    const status = await getBranchStatus(repository, candidate);

    if (status === 'missing') {
      context.log.debug(`Branch "${candidate}" does not exist, will work from default branch`);
      return { repository, branchName: candidate };
    }

    if (status === 'stale') {
      context.log.debug(
        `Branch "${candidate}" has no open PR, deleting it to start fresh from default branch`,
      );
      await repository.deleteBranch({ branchName: candidate });
      return { repository, branchName: candidate };
    }

    context.log.debug(`Branch "${candidate}" has an open PR the bot didn't open, trying another`);
  }

  throw new AllContributorBotError(
    `Every branch name from \`${branchName}\` to \`${branchName}-${MAX_BRANCH_ATTEMPTS}\` has an open pull request that I didn't open. Please close one of them and try again.`,
  );
}

/**
 * Check whether a branch is free to use.
 *
 * @param {Repository} repository - The repository to look in.
 * @param {string} branchName - The branch to check.
 * @returns {Promise<'missing' | 'stale' | 'taken'>} "missing" if the branch doesn't exist,
 *   "stale" if it exists with no open PR, or "taken" if it has an open PR.
 * @throws {Error} Any GitHub error other than the branch not existing.
 */
async function getBranchStatus(repository, branchName) {
  try {
    await repository.getRef(branchName);
  } catch (error) {
    if (error instanceof BranchNotFoundError) return 'missing';
    throw error;
  }

  const result = await repository.getPullRequestsBy({ branchName, state: 'open' });
  return result.data.length > 0 ? 'taken' : 'stale';
}
