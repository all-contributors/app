import { describe, expect, test, vi } from 'vitest';

import { BOT_LOGIN } from '../../lib/bot-login.js';
import Repository from '../../lib/modules/repository.js';

/**
 * Build a Repository without a probot context, using fake GitHub pulls calls.
 *
 * @param {object} pulls - Stands in for octokit.rest.pulls, such as { list }.
 * @returns {Repository} A repository for owner/repo whose default branch is main.
 */
function fakeRepository(pulls) {
  const repository = Object.create(Repository.prototype);
  repository.owner = 'owner';
  repository.repo = 'repo';
  repository.defaultBranch = 'main';
  repository.log = { debug: () => {} };
  repository.octokit = { rest: { pulls } };
  return repository;
}

describe('Repository.getPullRequestsBy', () => {
  test('returns the pull requests GitHub lists for the branch', async () => {
    const response = { data: [{ number: 1 }] };
    const repository = fakeRepository({ list: async () => response });

    await expect(
      repository.getPullRequestsBy({ branchName: 'all-contributors/add-octocat', state: 'open' }),
    ).resolves.toStrictEqual(response);
  });

  test('returns no pull requests when listing them fails', async () => {
    const repository = fakeRepository({
      list: async () => {
        throw new Error('GitHub is down');
      },
    });

    await expect(
      repository.getPullRequestsBy({ branchName: 'all-contributors/add-octocat', state: 'open' }),
    ).resolves.toStrictEqual({ data: [] });
  });
});

describe('Repository.createPullRequest', () => {
  test('updates an open pull request that has no body', async () => {
    const update = vi.fn();
    const repository = fakeRepository({
      create: async () => {
        throw Object.assign(new Error('A pull request already exists'), { status: 422 });
      },
      list: async () => ({
        data: [{ number: 7, body: null, html_url: 'https://github.com/owner/repo/pull/7' }],
      }),
      update,
    });

    const result = await repository.createPullRequest({
      title: 'docs: add octocat as a contributor for code',
      header: 'Adds contributors',
      body: '- @octocat for code',
      branchName: 'all-contributors/add-octocat',
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ pull_number: 7, body: '\n- @octocat for code' }),
    );
    expect(result).toStrictEqual({
      pullRequestURL: 'https://github.com/owner/repo/pull/7',
      pullCreated: false,
    });
  });

  test("throws GitHub's error when a 422 isn't about an open pull request", async () => {
    const githubError = Object.assign(new Error('No commits between main and branch'), {
      status: 422,
    });
    const update = vi.fn();
    const repository = fakeRepository({
      create: async () => {
        throw githubError;
      },
      list: async () => ({ data: [] }),
      update,
    });

    await expect(
      repository.createPullRequest({
        title: 'docs: add octocat as a contributor for code',
        header: 'Adds contributors',
        body: '- @octocat for code',
        branchName: 'all-contributors/add-contributors',
      }),
    ).rejects.toBe(githubError);
    expect(update).not.toHaveBeenCalled();
  });
});

/**
 * Build a fake open pull request with only the fields findOpenBotPullRequest reads.
 *
 * @param {object} [overrides] - Fields to change from the default bot PR.
 * @param {string} [overrides.ref] - The PR's branch name.
 * @param {string|null} [overrides.fullName] - The head repo's full name, or null for a deleted fork.
 * @param {string} [overrides.login] - The login of the PR's author.
 * @returns {object} A pull request like the ones pulls.list returns.
 */
function fakeOpenPullRequest({
  ref = 'all-contributors/add-jane',
  fullName = 'owner/repo',
  login = BOT_LOGIN,
} = {}) {
  return {
    head: { ref, repo: fullName === null ? null : { full_name: fullName } },
    user: { login },
  };
}

/**
 * Build a Repository whose paginated pulls.list returns the given open pull requests.
 *
 * @param {object[]} openPulls - The open pull requests GitHub returns.
 * @returns {Repository} A fake repository for owner/repo.
 */
function fakeRepositoryWithOpenPulls(openPulls) {
  const repository = fakeRepository({ list: vi.fn() });
  repository.octokit.paginate = vi.fn().mockResolvedValue(openPulls);
  return repository;
}

describe('Repository.findOpenBotPullRequest', () => {
  test('returns the open bot pull request', async () => {
    const botPr = fakeOpenPullRequest();
    const repository = fakeRepositoryWithOpenPulls([botPr]);

    await expect(repository.findOpenBotPullRequest()).resolves.toBe(botPr);
  });

  test('asks GitHub for every page of open pull requests', async () => {
    const repository = fakeRepositoryWithOpenPulls([]);

    await repository.findOpenBotPullRequest();

    expect(repository.octokit.paginate).toHaveBeenCalledWith(repository.octokit.rest.pulls.list, {
      owner: 'owner',
      repo: 'repo',
      state: 'open',
      per_page: 100,
    });
  });

  test('returns undefined when no pull requests are open', async () => {
    const repository = fakeRepositoryWithOpenPulls([]);

    await expect(repository.findOpenBotPullRequest()).resolves.toBeUndefined();
  });

  test('ignores pull requests from forks', async () => {
    const repository = fakeRepositoryWithOpenPulls([
      fakeOpenPullRequest({ fullName: 'someone/fork' }),
    ]);

    await expect(repository.findOpenBotPullRequest()).resolves.toBeUndefined();
  });

  test('ignores pull requests whose fork was deleted', async () => {
    const repository = fakeRepositoryWithOpenPulls([fakeOpenPullRequest({ fullName: null })]);

    await expect(repository.findOpenBotPullRequest()).resolves.toBeUndefined();
  });

  test('ignores pull requests not opened by the bot', async () => {
    const repository = fakeRepositoryWithOpenPulls([fakeOpenPullRequest({ login: 'jane' })]);

    await expect(repository.findOpenBotPullRequest()).resolves.toBeUndefined();
  });

  test('ignores branches without the all-contributors/ prefix', async () => {
    const repository = fakeRepositoryWithOpenPulls([
      fakeOpenPullRequest({ ref: 'renovate/eslint' }),
    ]);

    await expect(repository.findOpenBotPullRequest()).resolves.toBeUndefined();
  });

  test('skips pull requests that do not match and returns the bot one', async () => {
    const botPr = fakeOpenPullRequest({ ref: 'all-contributors/add-sam' });
    const repository = fakeRepositoryWithOpenPulls([fakeOpenPullRequest({ login: 'jane' }), botPr]);

    await expect(repository.findOpenBotPullRequest()).resolves.toBe(botPr);
  });
});
