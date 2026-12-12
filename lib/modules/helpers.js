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

// Join names for a PR title: "jane", "jane and sam", "jane, sam, and lu".
// Four or more show the first two plus a count: "jane, sam, and 2 more".
export function formatNames(names) {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;

  if (shown.length === 1) return shown[0];
  if (shown.length === 2) return `${shown[0]} and ${shown[1]}`;
  return `${shown.slice(0, -1).join(', ')}, and ${shown.at(-1)}`;
}

// PR title text for people = [{ who, contributions }].
// One person keeps the contribution types; several list names only.
export function generateContributorsTitle(people) {
  const nameText = formatNames(people.map((p) => p.who));

  if (people.length === 1) {
    return generatePrTitle(`add ${nameText} as a contributor`, people[0].contributions);
  }
  return `add ${nameText} as contributors`;
}

// PR body text: one "Adds @who ..." line per person.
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
