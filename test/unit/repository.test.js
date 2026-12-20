import { describe, expect, test, vi } from 'vitest';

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
});
