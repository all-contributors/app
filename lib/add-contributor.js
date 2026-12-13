import convertMessage from 'commit-conv';

import getUserDetails from './get-user-details.js';
import ContentFiles from './modules/content-files.js';
import {
  generateContributorsLines,
  generateContributorsTitle,
  generatePrBody,
} from './modules/helpers.js';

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
 * @returns {Promise<{ pullRequestURL?: string, pullCreated?: boolean, added: object[] }>}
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
    const user = await addContributorToConfig({ context, who, contributions, config });
    if (user.skipped) {
      commentReply.reply(`@${who} already contributed before to ${contributions.join(', ')}`);
      continue;
    }
    added.push({ who, contributions, user });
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
  for (const { who, contributions, user } of added) {
    commentReply.reply(
      user.alreadyHad.length > 0
        ? `@${who} is already a contributor for ${user.alreadyHad.join(', ')}, adding them for ${user.newTypes.join(', ')}`
        : `Adding @${who} for ${contributions.join(', ')}`,
    );
  }

  // Then link the PR
  const message = pullCreated
    ? `I've put up [a pull request](${pullRequestURL}) for these changes! :tada:`
    : `I've updated [the pull request](${pullRequestURL}) with these changes! :tada:`;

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
 * @returns {Promise<object>} `{ skipped: true }` if they already have every
 *   requested type. Otherwise `{ id, login, alreadyHad, newTypes }`, where
 *   `alreadyHad` and `newTypes` split the requested types.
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
    return { skipped: true };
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
 * Build the PR title and body, then create the PR or update the open one.
 *
 * @param {object} params
 * @param {object} params.repository - The repository to open the PR in.
 * @param {object} params.config - The repository's all-contributors config.
 * @param {object} params.commentReply - Used for who asked and the comment link.
 * @param {{ who: string, contributions: string[] }[]} params.people - The people being added.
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
  const { commitConvention, commitType, skipCi } = config.get();

  const title = convertMessage({
    tag: commitType,
    msg: generateContributorsTitle(people),
    convention: commitConvention,
  });

  const bodyMessage = `${generateContributorsLines(people)}\n\nThis was requested by ${commentReply.replyingToWho()} [in this comment](${commentReply.replyingToWhere()})`;
  const body = generatePrBody(bodyMessage, skipCi);

  return repository.createPullRequestFromFiles({
    title,
    body,
    filesByPath,
    branchName,
    convention: commitConvention,
    commitType,
  });
}
