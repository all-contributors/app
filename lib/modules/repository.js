import convertMessage from 'commit-conv';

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
  }

  getFullname() {
    return `${this.owner}/${this.repo}`;
  }

  setBaseBranch(branchName) {
    this.baseBranch = branchName;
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

      // body already ends with [skip ci] when skipCi is on, so drop the old one
      const previousBody = (existingPullRequest.body || '').replace(/\n*\[skip ci\]\s*$/, '');

      // Keep the earlier list items and add this comment's items below them
      this.log.debug('Updating the open pull request title and body');
      await this.octokit.rest.pulls.update({
        owner: this.owner,
        repo: this.repo,
        pull_number: existingPullRequest.number,
        title,
        body: `${previousBody}\n${body}`,
      });

      return {
        pullRequestURL: existingPullRequest.html_url,
        pullCreated: false,
      };
    }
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
