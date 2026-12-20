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

  // The bot never deletes a branch or commits to one it isn't sure is its own.
  // If the shared name exists for any reason, it tries add-contributors-2, -3, and so on.
  for (let attempt = 1; attempt <= MAX_BRANCH_ATTEMPTS; attempt += 1) {
    const candidate = attempt === 1 ? branchName : `${branchName}-${attempt}`;

    if (!(await branchExists(repository, candidate))) {
      context.log.debug(`Branch "${candidate}" does not exist, will work from default branch`);
      return { repository, branchName: candidate };
    }

    context.log.debug(`Branch "${candidate}" already exists, trying another name`);
  }

  throw new AllContributorBotError(
    `Every branch name from \`${branchName}\` to \`${branchName}-${MAX_BRANCH_ATTEMPTS}\` already exists. Please delete the ones you no longer need and try again.`,
  );
}

/**
 * Check whether a branch exists.
 *
 * @param {Repository} repository - The repository to look in.
 * @param {string} branchName - The branch to check.
 * @returns {Promise<boolean>} True if the branch exists.
 * @throws {Error} Any GitHub error other than the branch not existing.
 */
async function branchExists(repository, branchName) {
  try {
    await repository.getRef(branchName);
    return true;
  } catch (error) {
    if (error instanceof BranchNotFoundError) return false;
    throw error;
  }
}
