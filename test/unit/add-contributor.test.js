import { describe, expect, test } from 'vitest';

import { getDefaultBranchContributors } from '../../lib/add-contributor.js';
import { ResourceNotFoundError } from '../../lib/modules/errors.js';

/**
 * Build a fake repository whose getFile runs the given function.
 *
 * @param {Function} getFile - Stands in for repository.getFile.
 * @returns {object} A repository with a default branch and getFile.
 */
function fakeRepository(getFile) {
  return { defaultBranch: 'main', getFile };
}

describe('getDefaultBranchContributors', () => {
  test('returns the contributors from the default branch config', async () => {
    const contributors = [{ login: 'octocat', contributions: ['code'] }];
    const repository = fakeRepository(async () => ({
      content: JSON.stringify({ contributors }),
    }));

    await expect(getDefaultBranchContributors(repository)).resolves.toStrictEqual(contributors);
  });

  test('returns an empty list when the config has no contributors key', async () => {
    const repository = fakeRepository(async () => ({
      content: JSON.stringify({ projectName: 'repo' }),
    }));

    await expect(getDefaultBranchContributors(repository)).resolves.toStrictEqual([]);
  });

  test('returns an empty list when the default branch has no config', async () => {
    const repository = fakeRepository(async () => {
      throw new ResourceNotFoundError('.all-contributorsrc', 'owner/repo');
    });

    await expect(getDefaultBranchContributors(repository)).resolves.toStrictEqual([]);
  });

  test('rethrows errors other than a missing file', async () => {
    const repository = fakeRepository(async () => {
      throw new Error('GitHub is down');
    });

    await expect(getDefaultBranchContributors(repository)).rejects.toThrow('GitHub is down');
  });
});
