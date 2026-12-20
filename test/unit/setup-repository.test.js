import { afterEach, describe, expect, it, vi } from 'vitest';

import { AllContributorBotError, BranchNotFoundError } from '../../lib/modules/errors.js';
import Repository from '../../lib/modules/repository.js';
import setupRepository from '../../lib/setup-repository.js';

vi.mock('../../lib/modules/repository.js', () => {
  class Repository {}

  Repository.prototype.getRef = vi.fn();
  Repository.prototype.deleteBranch = vi.fn();
  Repository.prototype.getPullRequestsBy = vi.fn();
  Repository.prototype.setBaseBranch = vi.fn();
  Repository.prototype.setOpenPullRequest = vi.fn();
  Repository.prototype.findOpenBotPullRequest = vi.fn().mockResolvedValue(undefined);

  return { default: Repository };
});

describe('Setup Repository', () => {
  const mockBranchName = 'all-contributors/add-hertzg-tenshiAMD';
  const mockContext = {
    log: {
      debug() {},
    },
  };

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('should base off latest on first time request', async () => {
    Repository.prototype.getRef.mockReturnValue(
      Promise.reject(new BranchNotFoundError(mockBranchName)),
    );

    const result = await setupRepository({ branchName: mockBranchName, context: mockContext });

    expect(result.branchName).toBe(mockBranchName);
    expect(result.repository).toBeInstanceOf(Repository);
    expect(Repository.prototype.getRef).toHaveBeenCalledWith(mockBranchName);
    expect(Repository.prototype.deleteBranch).not.toHaveBeenCalled();
    expect(Repository.prototype.getPullRequestsBy).not.toHaveBeenCalled();
    expect(Repository.prototype.setBaseBranch).not.toHaveBeenCalled();
  });

  it('should delete existing dangling (already merged) branches then recreate new pr', async () => {
    Repository.prototype.getRef.mockReturnValue(Promise.resolve());
    Repository.prototype.getPullRequestsBy.mockReturnValue(Promise.resolve({ data: [] }));

    await setupRepository({ branchName: mockBranchName, context: mockContext });

    expect(Repository.prototype.getRef).toHaveBeenCalledWith(mockBranchName);
    expect(Repository.prototype.deleteBranch).toHaveBeenCalledTimes(1);
    expect(Repository.prototype.deleteBranch).toHaveBeenCalledWith({
      branchName: mockBranchName,
    });
    expect(Repository.prototype.setBaseBranch).not.toHaveBeenCalled();
    expect(Repository.prototype.getPullRequestsBy).toHaveBeenCalledTimes(1);
    expect(Repository.prototype.getPullRequestsBy).toHaveBeenCalledWith({
      branchName: mockBranchName,
      state: 'open',
    });
  });

  it("should try a numbered branch when someone else's PR is open on the branch", async () => {
    // The first name exists with an open PR; the second name doesn't exist yet
    Repository.prototype.getRef
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new BranchNotFoundError(`${mockBranchName}-2`));
    Repository.prototype.getPullRequestsBy.mockResolvedValueOnce({ data: [{}] });

    const result = await setupRepository({ branchName: mockBranchName, context: mockContext });

    expect(result.branchName).toBe(`${mockBranchName}-2`);
    expect(Repository.prototype.getRef).toHaveBeenNthCalledWith(2, `${mockBranchName}-2`);
    expect(Repository.prototype.deleteBranch).not.toHaveBeenCalled();
    expect(Repository.prototype.setBaseBranch).not.toHaveBeenCalled();
  });

  it('should give up with a clear error when every numbered branch is taken', async () => {
    Repository.prototype.getRef.mockResolvedValue();
    Repository.prototype.getPullRequestsBy.mockResolvedValue({ data: [{}] });

    await expect(
      setupRepository({ branchName: mockBranchName, context: mockContext }),
    ).rejects.toBeInstanceOf(AllContributorBotError);
    expect(Repository.prototype.getRef).toHaveBeenCalledTimes(10);
    expect(Repository.prototype.deleteBranch).not.toHaveBeenCalled();
  });

  it('should reuse an open bot PR, even for a different contributor', async () => {
    const openBotBranch = 'all-contributors/add-jane';
    const openBotPr = { head: { ref: openBotBranch } };
    Repository.prototype.findOpenBotPullRequest.mockResolvedValueOnce(openBotPr);

    const result = await setupRepository({ branchName: mockBranchName, context: mockContext });

    expect(result.branchName).toBe(openBotBranch);
    expect(Repository.prototype.setOpenPullRequest).toHaveBeenCalledWith(openBotPr);
    expect(Repository.prototype.getRef).not.toHaveBeenCalled();
    expect(Repository.prototype.deleteBranch).not.toHaveBeenCalled();
  });
});
