import { describe, expect, test } from 'vitest';

import Config from '../../lib/modules/config.js';
import { AllContributorBotError } from '../../lib/modules/errors.js';

describe('Config', () => {
  test('ensure default options', async () => {
    const config = new Config();

    expect(config.options.files).toStrictEqual(['README.md']);
    expect(config.options.contributorsPerLine).toStrictEqual(7);
    expect(config.options.commitType).toStrictEqual('docs');
    expect(config.options.commitConvention).toStrictEqual('angular');
    expect(config.options.skipCi).toStrictEqual(true);
    expect(config.options.imageSize).toStrictEqual(100);
    expect(config.options.commit).toStrictEqual(false);
    expect(config.options.contributors).toStrictEqual([]);
  });

  test('ensure fallback values for options', async () => {
    const config = new Config(null, {});
    config.get();

    expect(config.options.files).toStrictEqual(['README.md']);
    expect(config.options.contributorsPerLine).toStrictEqual(7);
    expect(config.options.commitType).toStrictEqual('docs');
    expect(config.options.commitConvention).toStrictEqual('angular');
    expect(config.options.skipCi).toStrictEqual(true);
    expect(config.options.imageSize).toStrictEqual(100);
    expect(config.options.commit).toStrictEqual(false);
    expect(config.options.contributors).toStrictEqual([]);
  });

  test('invalid value for `files` option', async () => {
    const config = new Config(null, { files: 'tenshia.md' });
    config.get();

    expect(config.options.files).toStrictEqual(['README.md']);
  });

  test('invalid value for `commitType` option', async () => {
    const config = new Config(null, { commitType: null });
    config.get();

    expect(config.options.commitType).toStrictEqual('docs');
  });

  test('invalid value for `commitConvention` option', async () => {
    const config = new Config(null, { commitConvention: null });
    config.get();

    expect(config.options.commitConvention).toStrictEqual('angular');
  });

  test('invalid value for `contributorsPerLine` option', async () => {
    const config = new Config(null, { contributorsPerLine: '7' });
    config.get();

    expect(config.options.contributorsPerLine).toStrictEqual(7);
  });

  test('invalid value for `contributors` option', async () => {
    const config = new Config(null, { contributors: null });
    config.get();

    expect(config.options.contributors).toStrictEqual([]);
  });

  test.each([
    ['chore(someScope)', 'angular', `"chore(someScope)" isn't a tag in the angular convention`],
    ['docs', 'conventional', `"conventional" isn't a valid/supported convention`],
  ])('fetch rejects commit type %s with convention %s', async (type, convention, reason) => {
    const config = new Config(repositoryWith({ commitType: type, commitConvention: convention }));

    const error = await config.fetch().catch((error) => error);

    expect(error).toBeInstanceOf(AllContributorBotError);
    expect(error.message).toContain('invalid `commitType` or `commitConvention`');
    expect(error.message).toContain(reason);
  });

  test.each([
    [undefined, undefined],
    ['chore', 'angular'],
    ['chore(someScope)', 'none'],
  ])('fetch accepts commit type %s with convention %s', async (type, convention) => {
    const config = new Config(repositoryWith({ commitType: type, commitConvention: convention }));

    await expect(config.fetch()).resolves.toMatchObject({ commitType: type ?? 'docs' });
  });
});

function repositoryWith(options) {
  return { getFile: async () => ({ content: JSON.stringify(options), sha: 'abc' }) };
}
