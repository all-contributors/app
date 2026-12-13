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
 * Build the PR body lines, one "Adds @who as a contributor for ..." line per person.
 *
 * @param {{ who: string, contributions: string[] }[]} people - The people being added.
 * @returns {string} The lines, joined with newlines.
 */
export function generateContributorsLines(people) {
  return people
    .map((p) => `Adds @${p.who} as a contributor for ${p.contributions.join(', ')}.`)
    .join('\n');
}

export function generatePrTitle(message, contributions) {
  const contributionsTitlePartLimit = 3;

  let contributionsTitlePartText = contributions.join(', ');

  const arr = contributions.slice(0, contributionsTitlePartLimit);
  if (contributions.length > contributionsTitlePartLimit)
    arr[arr.length - 1] = `${contributions.length - 2} more`;
  if (arr.length > 1)
    contributionsTitlePartText = arr.slice(0, arr.length - 1).join(', ') + ', and ' + arr.slice(-1);

  return [message, `for ${contributionsTitlePartText}`].join(' ');
}
