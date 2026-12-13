import addContributor from './add-contributor.js';
import getConfig from './get-config.js';
import parseComment from './parse-comment.js';
import setupRepository from './setup-repository.js';
import toSafeGitReferenceName from './to-safe-git-reference-name.js';
import { readIssueComment } from './webhook-payload-fields.js';

/**
 * Handle an issue comment that mentions the bot.
 *
 * Parses who to add, sets up the repository and config once, and adds
 * everyone in a single PR. Logs one line per person.
 *
 * @param {object} params
 * @param {object} params.context - The Probot context for the webhook event.
 * @param {object} params.commentReply - Collects the bot's reply to the comment.
 * @returns {Promise<void>}
 */
export default async function processIssueComment({ context, commentReply }) {
  const fields = readIssueComment(context.payload);

  const { action, contributors: requestedContributors } = parseComment(fields.commentBody);

  if (action !== 'add') {
    context.log.info(`Unknown action "${action}"`);
    commentReply.reply(`I could not determine your intention.`);
    commentReply.reply(
      `Basic usage: @all-contributors please add @someone for code, doc and infra`,
    );
    commentReply.reply(
      `For other usages see the [documentation](https://allcontributors.org/en/app/guides/usage/)`,
    );
    return;
  }
  const everyone = Object.entries(requestedContributors).map(([who, contributions]) => ({
    who,
    contributions,
  }));
  const contributorsWithValidTypes = everyone.filter((p) => p.contributions.length > 0);

  if (contributorsWithValidTypes.length === 0) {
    everyone.forEach((p) => logResult({ context, fields, action, person: p }));
    commentReply.reply(
      `Oops. Did you specify a contribution? I couldn't find any in your request.
      Please make sure to include a [valid contribution type](https://allcontributors.org/en/project/specification/emoji-key/), so I can process it for you.`,
    );

    return;
  }

  const first = toSafeGitReferenceName(contributorsWithValidTypes[0].who);
  const branchName =
    contributorsWithValidTypes.length === 1
      ? `all-contributors/add-${first}`
      : `all-contributors/add-${first}-and-${contributorsWithValidTypes.length - 1}-more`;

  // Set up the repository and config once for the whole comment
  const repository = await setupRepository({ context, branchName });
  const config = await getConfig(repository);
  repository.setSkipCi(config.options.skipCi);

  const { pullCreated, added } = await addContributor({
    context,
    commentReply,
    repository,
    config,
    people: contributorsWithValidTypes,
    branchName,
  });

  // One log line per person, in comment order
  everyone.forEach((p) => logResult({ context, fields, action, person: p, added, pullCreated }));
}

/**
 * Log what happened to one person: no types given, added, or already had them.
 *
 * @param {object} params
 * @param {object} params.context - The Probot context for the webhook event.
 * @param {object} params.fields - Fields read from the webhook payload.
 * @param {string} params.action - The parsed action, such as "add".
 * @param {{ who: string, contributions: string[] }} params.person - The person to log.
 * @param {import('./add-contributor.js').AddedContributor[]} [params.added=[]] - The people who were added.
 * @param {boolean} [params.pullCreated] - Whether a new PR was created.
 * @returns {void}
 */
function logResult({ context, fields, action, person, added = [], pullCreated }) {
  const { who, contributions } = person;
  const log = makeLog({ context, fields, action, who, contributions });

  if (contributions.length === 0) {
    log.info(`No contributions for ${who}`);
    return;
  }

  const match = added.find((p) => p.who === who);
  if (match) {
    const { alreadyHad, newTypes } = match;
    const msg =
      alreadyHad.length > 0
        ? `${who} already has ${alreadyHad.join(', ')}, added for ${newTypes.join(', ')}`
        : `${who} added for ${contributions.join(', ')}`;
    log.info(
      {
        pullCreated,
        success: true,
        createdFor: match.id,
        createdForType: 'user',
        createdForLogin: match.login.toLowerCase(),
      },
      msg,
    );
  } else {
    log.info({ pullCreated, success: true }, `${who} already has ${contributions.join(', ')}`);
  }
}

/**
 * Create a logger with one contributor's details attached to every line.
 *
 * @param {object} params
 * @param {object} params.context - The Probot context for the webhook event.
 * @param {object} params.fields - Fields read from the webhook payload.
 * @param {string} params.action - The parsed action, such as "add".
 * @param {string} params.who - The contributor's GitHub username.
 * @param {string[]} params.contributions - The requested contribution types.
 * @returns {object} A child logger.
 */
function makeLog({ context, fields, action, who, contributions }) {
  return context.log.child({
    who,
    action,
    contributions,
    account: fields.ownerId,
    accountType: fields.ownerType.toLowerCase(),
    accountLogin: fields.ownerLogin,
    createdBy: fields.authorId,
    createdByLogin: fields.authorLogin,
    createdByType: fields.authorType.toLowerCase(),
    repository: fields.repoId,
    private: fields.repoPrivate,
    success: false,
  });
}
