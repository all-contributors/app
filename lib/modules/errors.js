export class AllContributorBotError extends Error {
  constructor(message) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class ResourceNotFoundError extends AllContributorBotError {
  constructor(filepath, fullRepoName) {
    super(`File ${filepath} was not found in the repository (${fullRepoName}).`);
    this.name = this.constructor.name;
  }
}

export class BranchNotFoundError extends AllContributorBotError {
  constructor(branchName) {
    super(`${branchName} does not exist`);
    this.name = this.constructor.name;
  }
}

/**
 * Error for a repository with no commits yet, so the bot has no branch to work from.
 *
 * @param {string} fullRepoName - The repository as "owner/repo".
 */
export class EmptyRepositoryError extends AllContributorBotError {
  constructor(fullRepoName) {
    super(
      `⚠️ You need at least a \`README.md\` file committed to \`${fullRepoName}\` for me to be able to add contributors. Please commit a \`README.md\` file and try again.`,
    );
    this.name = this.constructor.name;
  }
}

export class UserNotFoundError extends AllContributorBotError {
  constructor(username) {
    super(`Could not find the user \`${username}\` on github.`);
    this.name = this.constructor.name;
  }
}
