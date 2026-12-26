import convertMessage from 'commit-conv';

import getUserDetails from './get-user-details.js';
import ContentFiles from './modules/content-files.js';
import { ResourceNotFoundError } from './modules/errors.js';
import {
  generateContributorsLines,
  generateContributorsTitle,
  generatePrBody,
  getChangedContributors,
} from './modules/helpers.js';

/**
 * One person who was added to the config, as returned by `addContributor`.
 *
 * `who` and `login` usually look the same but aren't interchangeable:
 * use `who` in replies, so the bot echoes the comment, and `login` in logs
 * and IDs, because it matches GitHub's records.
 *
 * @typedef {object} AddedContributor
 * @property {string} who - The username as typed in the comment, such as "jane".
 * @property {string[]} contributions - The contribution types requested in the comment.
 * @property {number} id - The person's GitHub user ID.
 * @property {string} login - The person's username as GitHub spells it, such as "Jane".
 * @property {string[]} alreadyHad - Requested types they already had in the config.
 * @property {string[]} newTypes - Requested types added in this PR.
 */

/**
 * The opening text of every contributor PR body. The list of people goes below it.
 */
const PR_BODY_INTRO =
  'This pull request was opened by the [all-contributors bot](https://allcontributors.org/docs/en/bot/usage) to add people to your contributors list. It adds:';

/**
 * Add one or more people to the config and open a single PR for all of them.
 *
 * Skips anyone who already has every requested type, and posts a reply
 * for each person plus a link to the PR.
 *
 * @param {object} params
 * @param {object} params.context - The Probot context for the webhook event.
 * @param {object} params.commentReply - Collects the bot's reply to the comment.
 * @param {object} params.repository - The repository to update.
 * @param {object} params.config - The repository's all-contributors config.
 * @param {{ who: string, contributions: string[] }[]} params.people - The people to add.
 * @param {string} params.branchName - The branch for the PR.
 * @returns {Promise<{ pullRequestURL?: string, pullCreated?: boolean, added: AddedContributor[] }>}
 *   The PR's URL, whether a new PR was created, and the people who were added.
 *   Only `added` is set when nobody was added.
 */
export default async function addContributor({
  context,
  commentReply,
  repository,
  config,
  people,
  branchName,
}) {
  // If there are multiple contributors, add each to the config; skip anyone who already has the requested types
  const added = [];
  for (const { who, contributions } of people) {
    const result = await addContributorToConfig({ context, who, contributions, config });
    if (!result) {
      commentReply.reply(`@${who} already contributed before to ${contributions.join(', ')}`);
      continue;
    }
    added.push({ who, contributions, ...result });
  }

  if (added.length === 0) {
    return { added };
  }

  // Write the files and open (or update) one PR for everyone added
  const filesByPathToUpdate = await buildFilesToUpdate({ repository, config });

  const { pullRequestURL, pullCreated } = await openContributorPr({
    repository,
    config,
    commentReply,
    people: added,
    filesByPath: filesByPathToUpdate,
    branchName,
  });

  // Once the PR is up: one line per person, saying what they already had and what's being added
  for (const { who, contributions, alreadyHad, newTypes } of added) {
    commentReply.reply(
      alreadyHad.length > 0
        ? `@${who} is already a contributor for ${alreadyHad.join(', ')}, adding them for ${newTypes.join(', ')}`
        : `Adding @${who} for ${contributions.join(', ')}`,
    );
  }

  // Then link the PR
  const message = pullCreated
    ? `I've put up [a pull request](${pullRequestURL}) for these changes! :tada:`
    : `:point_right: I've updated [this pull request](${pullRequestURL}) with these changes! :tada:`;

  commentReply.reply(message);

  return { pullRequestURL, pullCreated, added };
}

/**
 * Look up one person on GitHub and add them to the config.
 *
 * @param {object} params
 * @param {object} params.context - The Probot context for the webhook event.
 * @param {string} params.who - The person's GitHub username.
 * @param {string[]} params.contributions - The requested contribution types.
 * @param {object} params.config - The repository's all-contributors config.
 * @returns {Promise<{ id: number, login: string, alreadyHad: string[], newTypes: string[] } | undefined>}
 *   The person's GitHub details and how the requested types split, or
 *   undefined if they already have every requested type.
 *   See {@link AddedContributor} for what each field means.
 */
async function addContributorToConfig({ context, who, contributions, config }) {
  // Get user info from GitHub
  const { id, login, name, avatar_url, profile } = await getUserDetails({
    octokit: context.octokit,
    username: who,
  });

  if (
    config.isContributorWithRequestedContributionTypeAlreadyExists({ login: who, contributions })
  ) {
    // Already has these types; the caller posts the reply
    return undefined;
  }

  // Split the request into types they already have and types that are new
  const existing = config.getExistingContributions(who);
  const alreadyHad = contributions.filter((type) => existing.includes(type));
  const newTypes = contributions.filter((type) => !existing.includes(type));

  // add user to config file
  await config.addContributor({
    login: who,
    contributions,
    name,
    avatar_url,
    profile,
  });

  return { id, login, alreadyHad, newTypes };
}

/**
 * Regenerate the contributor tables and collect every file the PR should change.
 *
 * @param {object} params
 * @param {object} params.repository - The repository to read files from.
 * @param {object} params.config - The repository's all-contributors config.
 * @returns {Promise<object>} Files keyed by path, each with `content` and
 *   `originalSha`. Includes the .all-contributorsrc file.
 */
async function buildFilesToUpdate({ repository, config }) {
  // fetch all files that are configured in .all-contributors.rc ("files" key)
  const contentFiles = new ContentFiles({
    repository,
  });
  await contentFiles.fetch(config);
  if (config.getOriginalSha() === undefined) {
    contentFiles.init();
  }
  contentFiles.generate(config);
  const filesByPathToUpdate = contentFiles.get();

  // add the `.all-contributorsrc` config file to list of files to update in PR
  filesByPathToUpdate[config.getPath()] = {
    content: config.getRaw(),
    originalSha: config.getOriginalSha(),
  };
  return filesByPathToUpdate;
}

/**
 * Read the contributors list from the default branch's .all-contributorsrc.
 *
 * @param {object} repository - The repository to read from.
 * @returns {Promise<object[]>} The default branch's contributors, or an empty
 *   list if the file isn't there yet.
 * @throws {Error} Any error from reading the file other than ResourceNotFoundError.
 */
export async function getDefaultBranchContributors(repository) {
  try {
    const { content } = await repository.getFile('.all-contributorsrc', repository.defaultBranch);
    return JSON.parse(content).contributors || [];
  } catch (error) {
    if (!(error instanceof ResourceNotFoundError)) {
      throw error;
    }
    return [];
  }
}

/**
 * Build the PR title and body, then create the PR or update the open one.
 *
 * @param {object} params
 * @param {object} params.repository - The repository to open the PR in.
 * @param {object} params.config - The repository's all-contributors config.
 * @param {object} params.commentReply - Used for who asked and the comment link.
 * @param {AddedContributor[]} params.people - The people being added.
 * @param {object} params.filesByPath - The files to commit, keyed by path.
 * @param {string} params.branchName - The branch for the PR.
 * @returns {Promise<{ pullRequestURL: string, pullCreated: boolean }>} The PR's
 *   URL, and true if a new PR was created rather than an open one updated.
 */
async function openContributorPr({
  repository,
  config,
  commentReply,
  people,
  filesByPath,
  branchName,
}) {
  const { commitConvention, commitType, skipCi, contributors } = config.get();

  // Everyone the PR adds, across all comments: the branch's config minus the default branch's
  const baseContributors = await getDefaultBranchContributors(repository);
  const prPeople = getChangedContributors(contributors, baseContributors);

  const title = convertMessage({
    tag: commitType,
    msg: generateContributorsTitle(prPeople),
    convention: commitConvention,
  });

  // A new PR gets the intro and this comment's list items. A reused PR keeps
  // its body and gets only the new list items added to the end.
  const bodyLines = generateContributorsLines(
    people.map(({ who, newTypes }) => ({ who, contributions: newTypes })),
    commentReply.replyingToWho(),
    commentReply.replyingToWhere(),
  );

  return repository.createPullRequestFromFiles({
    title,
    header: PR_BODY_INTRO,
    body: generatePrBody(bodyLines, skipCi),
    filesByPath,
    branchName,
    convention: commitConvention,
    commitType,
  });
}
