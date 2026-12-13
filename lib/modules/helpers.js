/**
 * Find the contributors a branch adds or changes compared with the default branch.
 *
 * @param {object[]} branchContributors - `contributors` from the branch's config.
 * @param {object[]} baseContributors - `contributors` from the default branch's config.
 * @returns {{ who: string, contributions: string[] }[]} Each person who is new or
 *   has new types, with only the types the branch adds.
 */
export function getChangedContributors(branchContributors, baseContributors) {
  const baseTypesByLogin = new Map(baseContributors.map((c) => [c.login, c.contributions]));
  const changed = [];
  for (const contributor of branchContributors) {
    const baseTypes = baseTypesByLogin.get(contributor.login) || [];
    const newTypes = contributor.contributions.filter((type) => !baseTypes.includes(type));
    // Keep only contributors that are new and/or have new types
    if (newTypes.length > 0) {
      changed.push({ who: contributor.login, contributions: newTypes });
    }
  }
  return changed;
}

export function generateValidProfileLink(blog, githubProfileURL) {
  const validRegexWithScheme =
    /^(http:\/\/www\.|https:\/\/www\.|http:\/\/|https:\/\/)?[a-z0-9]+([-.]{1}[a-z0-9]+)*\.[a-z]{2,5}(:[0-9]{1,5})?(\/.*)?$/;
  const validRegexWithoutScheme = /^[a-z0-9]+([-.]{1}[a-z0-9]+)*\.[a-z]{2,5}(:[0-9]{1,5})?(\/.*)?$/;
  if (validRegexWithoutScheme.test(blog)) return `http://${blog}`;
  if (validRegexWithScheme.test(blog)) return blog;
  return githubProfileURL || '';
}

export function generatePrBody(message, skipCi) {
  return skipCi ? message.concat('\n\n[skip ci]') : message;
}

/**
 * Join contributor names into readable text for a PR title.
 *
 * Four or more names show the first two plus a count.
 *
 * @param {string[]} names - The names to join.
 * @returns {string} The joined names.
 * @example
 * formatNames(['jane']); // "jane"
 * formatNames(['jane', 'sam']); // "jane and sam"
 * formatNames(['jane', 'sam', 'lu']); // "jane, sam, and lu"
 * formatNames(['jane', 'sam', 'lu', 'kai']); // "jane, sam, and 2 more"
 */
export function formatNames(names) {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;

  if (shown.length === 1) return shown[0];
  if (shown.length === 2) return `${shown[0]} and ${shown[1]}`;
  return `${shown.slice(0, -1).join(', ')}, and ${shown.at(-1)}`;
}

/**
 * Build the PR title text for the people being added.
 *
 * One person's title includes their contribution types. A title for
 * several people lists names only.
 *
 * @param {{ who: string, contributions: string[] }[]} people - The people being added.
 * @returns {string} The PR title text.
 * @example
 * generateContributorsTitle([{ who: 'jane', contributions: ['code'] }]);
 * // "add jane as a contributor for code"
 */
export function generateContributorsTitle(people) {
  const nameText = formatNames(people.map((p) => p.who));

  if (people.length === 1) {
    return generatePrTitle(`add ${nameText} as a contributor`, people[0].contributions);
  }
  return `add ${nameText} as contributors`;
}

/**
 * The opening text of every contributor PR body. The list of people goes below it.
 */
export const PR_BODY_INTRO =
  'This pull request was opened by the [all-contributors bot](https://allcontributors.org/docs/en/bot/usage) to add people to your contributors list. It adds:';

/**
 * Build the PR body's list items, one per person, each linking the request comment.
 *
 * @param {{ who: string, contributions: string[] }[]} people - The people being added.
 * @param {string} requestedBy - The login of the person who asked the bot.
 * @param {string} commentURL - The link to the comment with the request.
 * @returns {string} The list items, joined with newlines.
 * @example
 * generateContributorsLines([{ who: 'jane', contributions: ['code'] }], 'sam', 'https://...');
 * // "- @jane for code ([requested by @sam](https://...))"
 */
export function generateContributorsLines(people, requestedBy, commentURL) {
  return people
    .map(
      (p) =>
        `- @${p.who} for ${p.contributions.join(', ')} ([requested by @${requestedBy}](${commentURL}))`,
    )
    .join('\n');
}

/**
 * Add the contribution types to a PR title, joined the same way as names.
 *
 * @param {string} message - The start of the title, such as "add jane as a contributor".
 * @param {string[]} contributions - The contribution types.
 * @returns {string} The title with "for <types>" added.
 * @example
 * generatePrTitle('add jane as a contributor', ['code', 'review']);
 * // "add jane as a contributor for code and review"
 */
export function generatePrTitle(message, contributions) {
  return `${message} for ${formatNames(contributions)}`;
}
