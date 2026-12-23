import { describe, expect, test } from 'vitest';

import {
  formatNames,
  generateContributorsLines,
  generateContributorsTitle,
  generatePrBody,
  generatePrTitle,
  generateValidProfileLink,
  getChangedContributors,
} from '../../lib/modules/helpers.js';

describe('helpers', () => {
  describe('formatNames', () => {
    test('returns the name alone - with 1 name', () => {
      expect(formatNames(['jane'])).toEqual('jane');
    });

    test('joins with "and" and no comma - with 2 names', () => {
      expect(formatNames(['jane', 'sam'])).toEqual('jane and sam');
    });

    test('lists every name - with 3 names', () => {
      expect(formatNames(['jane', 'sam', 'lu'])).toEqual('jane, sam, and lu');
    });

    test('shows first 2 names plus a count - with 4 or more names', () => {
      expect(formatNames(['jane', 'sam', 'lu', 'kai', 'ana'])).toEqual('jane, sam, and 3 more');
    });
  });

  describe('generateContributorsTitle', () => {
    test('keeps contribution types - with 1 person', () => {
      const people = [{ who: 'jane', contributions: ['code', 'doc'] }];

      expect(generateContributorsTitle(people)).toEqual(
        'add jane as a contributor for code and doc',
      );
    });

    test('lists names only - with 2 people', () => {
      const people = [
        { who: 'jane', contributions: ['code'] },
        { who: 'sam', contributions: ['doc'] },
      ];

      expect(generateContributorsTitle(people)).toEqual('add jane and sam as contributors');
    });

    test('shortens the names - with 4 or more people', () => {
      const people = ['jane', 'sam', 'lu', 'kai'].map((who) => ({
        who,
        contributions: ['code'],
      }));

      expect(generateContributorsTitle(people)).toEqual(
        'add jane, sam, and 2 more as contributors',
      );
    });
  });

  describe('generateContributorsLines', () => {
    const url = 'https://github.com/o/r/issues/1#issuecomment-1';

    test('returns one list item - with 1 person', () => {
      const people = [{ who: 'jane', contributions: ['code', 'doc'] }];

      expect(generateContributorsLines(people, 'sam', url)).toEqual(
        `- @jane for code, doc ([requested by @sam](${url}))`,
      );
    });

    test('returns one list item per person, same link - with 2 people', () => {
      const people = [
        { who: 'jane', contributions: ['code'] },
        { who: 'lu', contributions: ['doc'] },
      ];

      expect(generateContributorsLines(people, 'sam', url)).toEqual(
        `- @jane for code ([requested by @sam](${url}))\n- @lu for doc ([requested by @sam](${url}))`,
      );
    });
  });

  describe('generatePrBody', () => {
    const message = 'This is a test';

    test('returns message without skip ci', async () => {
      const prBodyMessage = generatePrBody(message, false);

      expect(prBodyMessage).toEqual(message);
    });

    test('returns message with skip ci', async () => {
      const prBodyMessage = generatePrBody(message, true);

      expect(prBodyMessage).toEqual(message.concat('\n\n[skip ci]'));
    });
  });

  describe('generatePrTitle', () => {
    const message = 'add tenshiAMD as a contributor';

    test('returns valid message - with 1 contribution type/s', async () => {
      let contributions = ['code'];
      let validText = generatePrTitle(message, contributions);

      expect(validText).toEqual('add tenshiAMD as a contributor for code');
    });

    test('returns valid message - with 2 contribution type/s', async () => {
      let contributions = ['code', 'bug'];
      let validText = generatePrTitle(message, contributions);

      expect(validText).toEqual('add tenshiAMD as a contributor for code and bug');
    });

    test('returns valid message - with 3 contribution type/s', async () => {
      let contributions = ['code', 'bug', 'design'];
      let validText = generatePrTitle(message, contributions);

      expect(validText).toEqual('add tenshiAMD as a contributor for code, bug, and design');
    });

    test('returns valid message - with nth contribution type/s', async () => {
      let contributions = ['code', 'bug', 'a11y', 'design', 'review'];
      let validText = generatePrTitle(message, contributions);

      expect(validText).toEqual(
        `add tenshiAMD as a contributor for code, bug, and ${contributions.length - 2} more`,
      );
    });
  });

  describe('generateValidProfileLink', () => {
    const githubProfileUrl = 'https://github.com/tenshiAMD';

    test('returns valid link - valid URL format having `https` protocol', async () => {
      let url = 'https://tenshiamd.com';
      let validUrl = generateValidProfileLink(url, githubProfileUrl);

      expect(validUrl).toEqual(url);
    });

    test('returns valid link - valid URL format having `http` protocol', async () => {
      let url = 'http://tenshiamd.com';
      let validUrl = generateValidProfileLink(url, githubProfileUrl);

      expect(validUrl).toEqual(url);
    });

    test('returns valid link - valid URL format with `null` githubProfileUrl', async () => {
      let url = 'https://tenshiamd.com';
      let validUrl = generateValidProfileLink(url, null);

      expect(validUrl).toEqual(url);
    });

    test('returns valid link - valid URL format with `http` in between', async () => {
      let url = 'tenshhttpiamd.com';
      let validUrl = generateValidProfileLink(url, githubProfileUrl);

      expect(validUrl).toEqual(`http://${url}`);
    });

    test('returns valid link - valid URL format with `https` in between', async () => {
      let url = 'tenshhttpsiamd.com';
      let validUrl = generateValidProfileLink(url, githubProfileUrl);

      expect(validUrl).toEqual(`http://${url}`);
    });

    test('returns valid link - no protocol', async () => {
      let url = 'tenshiamd.com';
      let validUrl = generateValidProfileLink(url, githubProfileUrl);

      expect(validUrl).toEqual(`http://${url}`);
    });

    test('returns valid link - no protocol and starting with `http`', async () => {
      let url = 'httptenshiamd.com';
      let validUrl = generateValidProfileLink(url, githubProfileUrl);

      expect(validUrl).toEqual(`http://${url}`);
    });

    test('returns valid link - no protocol and starting with `https`', async () => {
      let url = 'httpstenshiamd.com';
      let validUrl = generateValidProfileLink(url, githubProfileUrl);

      expect(validUrl).toEqual(`http://${url}`);
    });

    test('returns valid link - uppercase host and scheme', async () => {
      expect(generateValidProfileLink('https://Example.COM', githubProfileUrl)).toEqual(
        'https://Example.COM',
      );
      expect(generateValidProfileLink('HTTPS://example.com', githubProfileUrl)).toEqual(
        'HTTPS://example.com',
      );
      expect(generateValidProfileLink('Example.com', githubProfileUrl)).toEqual(
        'http://Example.com',
      );
    });

    test('returns valid link - long top-level domain', async () => {
      expect(generateValidProfileLink('example.technology', githubProfileUrl)).toEqual(
        'http://example.technology',
      );
      expect(
        generateValidProfileLink('https://www.example.museum/about', githubProfileUrl),
      ).toEqual('https://www.example.museum/about');
    });

    test('returns valid link - incomplete URL format', async () => {
      let url = 'contributor';
      let validUrl = generateValidProfileLink(url, githubProfileUrl);

      expect(validUrl).toEqual(githubProfileUrl);
    });

    test('returns valid link - incomplete URL format with `null` githubProfileUrl', async () => {
      let url = 'contributor';
      let validUrl = generateValidProfileLink(url, null);

      expect(validUrl).toEqual('');
    });
  });

  describe('getChangedContributors', () => {
    const baseContributors = [
      { login: 'jane', contributions: ['code'] },
      { login: 'kim', contributions: ['doc'] },
    ];

    test('returns only the new types - person on the default branch', () => {
      const branchContributors = [{ login: 'jane', contributions: ['code', 'review'] }];

      expect(getChangedContributors(branchContributors, baseContributors)).toEqual([
        { who: 'jane', contributions: ['review'] },
      ]);
    });

    test('returns every type - person new on the branch', () => {
      const branchContributors = [{ login: 'sam', contributions: ['design', 'code'] }];

      expect(getChangedContributors(branchContributors, baseContributors)).toEqual([
        { who: 'sam', contributions: ['design', 'code'] },
      ]);
    });

    test('skips people with no new types', () => {
      const branchContributors = [{ login: 'kim', contributions: ['doc'] }];

      expect(getChangedContributors(branchContributors, baseContributors)).toEqual([]);
    });

    test('returns everyone changed, in branch order - mixed list', () => {
      const branchContributors = [
        { login: 'jane', contributions: ['code', 'review'] },
        { login: 'kim', contributions: ['doc'] },
        { login: 'sam', contributions: ['design'] },
      ];

      expect(getChangedContributors(branchContributors, baseContributors)).toEqual([
        { who: 'jane', contributions: ['review'] },
        { who: 'sam', contributions: ['design'] },
      ]);
    });
  });
});
