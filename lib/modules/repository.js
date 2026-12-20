import convertMessage from 'commit-conv';

import { BOT_LOGIN } from '../bot-login.js';
import { readIssueComment } from '../webhook-payload-fields.js';
import { BranchNotFoundError, EmptyRepositoryError, ResourceNotFoundError } from './errors.js';

export default class Repository {
  /**
   * @param {import('probot').Context} context
   */
  constructor(context) {
    const { defaultBranch } = readIssueComment(context.payload);
    const { repo, owner, octokit, log } = {
      ...context.repo(),
      octokit: context.octokit,
      log: context.log,
    };

    this.octokit = octokit;
    this.repo = repo;
    this.owner = owner;
    this.defaultBranch = defaultBranch;
    this.baseBranch = defaultBranch;
    this.log = log;
    this.skipCiString = '[skip ci]';
    this.openPullRequest = undefined;
  }

  getFullname() {
    return `${this.owner}/${this.repo}`;
  }

  setBaseBranch(branchName) {
    this.baseBranch = branchName;
  }

  /**
   * Work from an open bot PR: read its branch, and update the PR instead of creating one.
   *
   * @param {object} pullRequest - The open PR from GitHub's `pulls.list`.
   * @returns {void}
   */
  setOpenPullRequest(pullRequest) {
    this.openPullRequest = pullRequest;
    this.setBaseBranch(pullRequest.head.ref);
  }

  setSkipCi(skipCi) {
    this.skipCiString = skipCi ? '[skip ci]' : '';
  }

  /**
   * Read a file's content and SHA from the repo.
   *
   * @param {string} filePath - The file's path in the repo.
   * @param {string} [ref=this.baseBranch] - The branch to read from. Defaults to
   *   the base branch, which is the bot's branch when a PR is being reused.
   * @returns {Promise<{ content: string, sha: string }>} The decoded content and SHA.
   * @throws {ResourceNotFoundError} If the file doesn't exist on that branch.
   */
  async getFile(filePath, ref = this.baseBranch) {
    try {
      // https://octokit.github.io/rest.js/#api-Repos-getContents
      const file = await this.octokit.rest.repos.getContent({
        owner: this.owner,
        repo: this.repo,
        path: filePath,
        ref,
      });
      // Contents can be an array if its a directory, should be an edge case, and we can just crash
      const contentBinary = file.data.content;
      const content = Buffer.from(contentBinary, 'base64').toString();
      return {
        content,
        sha: file.data.sha,
      };
    } catch (error) {
      /* istanbul ignore if */
      if (error.status !== 404) {
        throw error;
      }

      throw new ResourceNotFoundError(filePath, this.getFullname());
    }
  }

  async getMultipleFiles(filePathsArray) {
    // TODO: can probably optimise this instead of sending a request per file
    const repository = this;

    const getFilesMultiple = filePathsArray.map((filePath) => {
      return repository.getFile(filePath).then(({ content, sha }) => ({
        filePath,
        content,
        sha,
      }));
    });

    const getFilesMultipleList = await Promise.all(getFilesMultiple);
    const multipleFilesByPath = {};
    getFilesMultipleList.forEach(({ filePath, content, sha }) => {
      multipleFilesByPath[filePath] = {
        content,
        sha,
      };
    });

    return multipleFilesByPath;
  }

  async getRef(branchName) {
    try {
      const result = await this.octokit.rest.git.getRef({
        owner: this.owner,
        repo: this.repo,
        ref: `heads/${branchName}`,
      });
      return result.data.object.sha;
    } catch (error) {
      // GitHub answers 409 "Git Repository is empty." when there is no commit yet
      if (error.status === 409) {
        throw new EmptyRepositoryError(this.getFullname());
      }

      /* istanbul ignore if */
      if (error.status !== 404) {
        throw error;
      }

      throw new BranchNotFoundError(branchName);
    }
  }

  async createBranch(branchName) {
    const fromSha = await this.getRef(this.defaultBranch);

    // https://octokit.github.io/rest.js/#api-Git-createRef
    await this.octokit.rest.git.createRef({
      owner: this.owner,
      repo: this.repo,
      ref: `refs/heads/${branchName}`,
      sha: fromSha,
    });
  }

  async updateFile({ filePath, content, branchName, originalSha, convention, commitType }) {
    const contentBinary = Buffer.from(content).toString('base64');

    //octokit.github.io/rest.js/#api-Repos-updateFile
    await this.octokit.rest.repos.createOrUpdateFileContents({
      owner: this.owner,
      repo: this.repo,
      path: filePath,
      message: convertMessage({
        tag: commitType,
        msg: `update ${filePath} ${this.skipCiString}`,
        convention,
      }).trim(),
      content: contentBinary,
      sha: originalSha,
      branch: branchName,
    });
  }

  async createFile({ filePath, content, branchName, convention, commitType }) {
    const contentBinary = Buffer.from(content).toString('base64');

    //octokit.github.io/rest.js/#api-Repos-createFile
    await this.octokit.rest.repos.createOrUpdateFileContents({
      owner: this.owner,
      repo: this.repo,
      path: filePath,
      message: convertMessage({
        tag: commitType,
        msg: `create ${filePath} ${this.skipCiString}`,
        convention,
      }).trim(),
      content: contentBinary,
      branch: branchName,
    });
  }

  async createOrUpdateFile({ filePath, content, branchName, originalSha, convention, commitType }) {
    if (originalSha === undefined) {
      await this.createFile({ filePath, content, branchName, convention, commitType });
    } else {
      await this.updateFile({
        filePath,
        content,
        branchName,
        originalSha,
        convention,
        commitType,
      });
    }
  }

  async createOrUpdateFiles({ filesByPath, branchName, convention, commitType }) {
    const repository = this;
    const createOrUpdateFilesMultiple = Object.entries(filesByPath).map(
      ([filePath, { content, originalSha }]) => {
        return repository.createOrUpdateFile({
          filePath,
          content,
          branchName,
          originalSha,
          convention,
          commitType,
        });
      },
    );

    await Promise.all(createOrUpdateFilesMultiple);
  }

  async getPullRequestsBy({ branchName, state }) {
    try {
      return await this.octokit.rest.pulls.list({
        owner: this.owner,
        repo: this.repo,
        state,
        head: `${this.owner}:${branchName}`,
      });
    } catch {
      return { data: [] };
    }
  }

  /**
   * Find an open contributor PR opened by the bot in this repo.
   *
   * @returns {Promise<object|undefined>} The first matching PR, or undefined if none.
   */
  async findOpenBotPullRequest() {
    const pulls = await this.octokit.paginate(this.octokit.rest.pulls.list, {
      owner: this.owner,
      repo: this.repo,
      state: 'open',
      per_page: 100,
    });

    return pulls.find(
      (pr) =>
        pr.head.ref.startsWith('all-contributors/') &&
        pr.head.repo?.full_name === this.getFullname() &&
        pr.user?.login === BOT_LOGIN,
    );
  }

  /**
   * Find the open pull request for a branch.
   *
   * @param {object} options - Lookup options.
   * @param {string} options.branchName - The branch the PR was opened from.
   * @returns {Promise<object>} The first open PR from GitHub's `pulls.list`,
   *   including its `number` and `html_url`.
   */
  async getOpenPullRequest({ branchName }) {
    const results = await this.getPullRequestsBy({
      branchName,
      state: 'open',
    });
    return results.data[0];
  }

  /**
   * Open a PR for a branch, or update the one already open for it.
   *
   * @param {object} options - PR options.
   * @param {string} options.title - The PR title.
   * @param {string} options.header - The intro text, used only for a new PR.
   * @param {string} options.body - The list items for the PR body.
   * @param {string} options.branchName - The branch the PR is opened from.
   * @returns {Promise<{ pullRequestURL: string, pullCreated: boolean }>} The PR's
   *   URL, and true if a new PR was created rather than an open one updated.
   */
  async createPullRequest({ title, header, body, branchName }) {
    if (this.openPullRequest) {
      return this.updatePullRequest({ pullRequest: this.openPullRequest, title, body });
    }

    this.log.debug('Creating pull request');
    try {
      const result = await this.octokit.rest.pulls.create({
        owner: this.owner,
        repo: this.repo,
        title,
        body: `${header}\n\n${body}`,
        head: branchName,
        base: this.defaultBranch,
        maintainer_can_modify: true,
      });
      return {
        pullRequestURL: result.data.html_url,
        pullCreated: true,
      };
    } catch (error) {
      /* istanbul ignore if */
      if (error.status !== 422) {
        throw error;
      }

      this.log.debug('Pull request is already open, finding pull request...');
      const existingPullRequest = await this.getOpenPullRequest({
        branchName,
      });
      // The 422 meant something else, such as "No commits between main and branch"
      if (!existingPullRequest) throw error;

      return this.updatePullRequest({ pullRequest: existingPullRequest, title, body });
    }
  }

  /**
   * Update an open PR's title, and add this request's list items to its body.
   *
   * @param {object} options - Update options.
   * @param {object} options.pullRequest - The open PR, with its `number`, `body` and `html_url`.
   * @param {string} options.title - The new PR title.
   * @param {string} options.body - The list items to add to the PR body.
   * @returns {Promise<{ pullRequestURL: string, pullCreated: boolean }>} The PR's
   *   URL, and false because no new PR was created.
   */
  async updatePullRequest({ pullRequest, title, body }) {
    // body already ends with [skip ci] when skipCi is on, so drop the old one
    const previousBody = (pullRequest.body || '').replace(/\n*\[skip ci\]\s*$/, '');

    // Keep the earlier list items and add this comment's items below them
    this.log.debug('Updating the open pull request title and body');
    await this.octokit.rest.pulls.update({
      owner: this.owner,
      repo: this.repo,
      pull_number: pullRequest.number,
      title,
      body: `${previousBody}\n${body}`,
    });

    return {
      pullRequestURL: pullRequest.html_url,
      pullCreated: false,
    };
  }

  /**
   * Commit files to a branch, then open a PR for it or update the open one.
   *
   * @param {object} options - PR options.
   * @param {string} options.title - The PR title.
   * @param {string} options.header - The intro text, used only for a new PR.
   * @param {string} options.body - The list items for the PR body.
   * @param {object} options.filesByPath - The files to commit, keyed by path.
   * @param {string} options.branchName - The branch to commit to.
   * @param {string} options.convention - The commit message convention.
   * @param {string} options.commitType - The commit type, such as "docs".
   * @returns {Promise<{ pullRequestURL: string, pullCreated: boolean }>} The PR's
   *   URL, and true if a new PR was created rather than an open one updated.
   */
  async createPullRequestFromFiles({
    title,
    body,
    header,
    filesByPath,
    branchName,
    convention,
    commitType,
  }) {
    const branchNameExists = branchName === this.baseBranch;
    if (!branchNameExists) {
      await this.createBranch(branchName);
    }

    await this.createOrUpdateFiles({
      filesByPath,
      branchName,
      convention,
      commitType,
    });

    return this.createPullRequest({
      title,
      body,
      header,
      branchName,
    });
  }

  async deleteBranch({ branchName }) {
    try {
      await this.octokit.rest.git.deleteRef({
        owner: this.owner,
        repo: this.repo,
        ref: `heads/${branchName}`,
      });
    } catch {
      // /* istanbul ignore if */
      // if (error.status !== 404) {
      //   throw error;
      // }
      // throw new BranchNotFoundError(branchName);
    }
  }
}
