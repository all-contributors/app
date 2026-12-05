import { BranchNotFoundError } from './modules/errors.js';
import Repository from './modules/repository.js';

export default async function setupRepository({ context, branchName }) {
  const repository = new Repository(context);

  const hasOpenPullRequest = async ({ branchName }) => {
    const result = await repository.getPullRequestsBy({
      branchName,
      state: 'open',
    });

    // TODO: Possibly make sure the existing pull request is created by the bot?
    return result.data.length > 0;
  };

  try {
    await repository.getRef(branchName);
    const openPrExists = await hasOpenPullRequest({ branchName });

    if (openPrExists) {
      context.log.debug(`Branch "${branchName}" has an open PR, will work from this branch`);
      repository.setBaseBranch(branchName);
    } else {
      context.log.debug(
        `Branch "${branchName}" has no open PR, deleting it to start fresh from default branch`,
      );
      await repository.deleteBranch({ branchName });
    }
  } catch (error) {
    const isBranchNotFoundError = error instanceof BranchNotFoundError;

    /* istanbul ignore if */
    if (!isBranchNotFoundError) {
      throw error;
    }

    context.log.debug(`Branch "${branchName}" does not exist, will work from default branch`);
  }

  return repository;
}
