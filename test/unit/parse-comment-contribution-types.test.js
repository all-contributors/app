import { contributionTypes } from '@all-contributors/contribution-types';
import { describe, expect, test, vi } from 'vitest';

import parseComment from '../../lib/parse-comment.js';

vi.mock('@all-contributors/contribution-types', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    contributionTypes: {
      ...original.contributionTypes,
      // A type the parser has never heard of, to show new types need no change here
      newCamelType: { description: 'New camel type', symbol: '🆕' },
    },
  };
});

describe('parseComment contribution types', () => {
  // After "doc and" because compromise reads "for example" as the phrase, not the type
  test.each(Object.keys(contributionTypes))('recognizes %s', (type) => {
    expect(parseComment(`@all-contributors please add jakebolam for doc and ${type}`)).toEqual({
      action: 'add',
      contributors: {
        jakebolam: type === 'doc' ? ['doc'] : ['doc', type],
      },
    });
  });
});
