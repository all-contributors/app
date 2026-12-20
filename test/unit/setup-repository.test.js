import { afterEach, describe, expect, it, vi } from 'vitest';

import { AllContributorBotError, BranchNotFoundError } from '../../lib/modules/errors.js';
import Repository from '../../lib/modules/repository.js';
import setupRepository from '../../lib/setup-repository.js';

vi.mock('../../lib/modules/repository.js', () => {
  class Repository {}

  Repository.prototype.getRef = vi.fn();
  Repository.prototype.setOpenPullRequest = vi.fn();
  Repository.prototype.findOpenBotPullRequest = vi.fn();

  return { default: Repository };
});

describe('Setup Repository', () => {
  const mockBranchName = 'all-contributors/add-contributors';
  const mockContext = {
    log: {
      debug() {},
    },
  };

  afterEach(() => {
    vi.resetAllMocks();
  });

  it('should use the shared branch when it does not exist yet', async () => {
    Repository.prototype.getRef.mockRejectedValueOnce(new BranchNotFoundError(mockBranchName));

    const result = await setupRepository({ branchName: mockBranchName, context: mockContext });

    expect(result.branchName).toBe(mockBranchName);
    expect(result.repository).toBeInstanceOf(Repository);
    expect(Repository.prototype.getRef).toHaveBeenCalledWith(mockBranchName);
    expect(Repository.prototype.setOpenPullRequest).not.toHaveBeenCalled();
  });

  it('should try a numbered branch when the shared branch already exists', async () => {
    // The first name exists (an old bot branch or someone else's); the second doesn't
    Repository.prototype.getRef
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new BranchNotFoundError(`${mockBranchName}-2`));

    const result = await setupRepository({ branchName: mockBranchName, context: mockContext });

    expect(result.branchName).toBe(`${mockBranchName}-2`);
    expect(Repository.prototype.getRef).toHaveBeenNthCalledWith(1, mockBranchName);
    expect(Repository.prototype.getRef).toHaveBeenNthCalledWith(2, `${mockBranchName}-2`);
  });

  it('should give up with a clear error when every numbered branch exists', async () => {
    Repository.prototype.getRef.mockResolvedValue();

    await expect(
      setupRepository({ branchName: mockBranchName, context: mockContext }),
    ).rejects.toBeInstanceOf(AllContributorBotError);
    expect(Repository.prototype.getRef).toHaveBeenCalledTimes(10);
  });

  it('should pass on GitHub errors other than the branch not existing', async () => {
    const githubError = Object.assign(new Error('Server error'), { status: 500 });
    Repository.prototype.getRef.mockRejectedValueOnce(githubError);

    await expect(
      setupRepository({ branchName: mockBranchName, context: mockContext }),
    ).rejects.toBe(githubError);
    expect(Repository.prototype.getRef).toHaveBeenCalledTimes(1);
  });

  it('should reuse an open bot PR, even for a different contributor', async () => {
    const openBotBranch = 'all-contributors/add-jane';
    const openBotPr = { head: { ref: openBotBranch } };
    Repository.prototype.findOpenBotPullRequest.mockResolvedValueOnce(openBotPr);

    const result = await setupRepository({ branchName: mockBranchName, context: mockContext });

    expect(result.branchName).toBe(openBotBranch);
    expect(Repository.prototype.setOpenPullRequest).toHaveBeenCalledWith(openBotPr);
    expect(Repository.prototype.getRef).not.toHaveBeenCalled();
  });
});
