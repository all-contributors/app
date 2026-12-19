import { describe, expect, test } from 'vitest';

import isMessageForApp from '../../lib/is-message-for-app.js';

function createContext(commentBody) {
  return {
    payload: {
      comment: {
        body: commentBody,
      },
    },
  };
}

describe('isMessageForApp', () => {
  test.each([
    '@all-contributors please add @jakebolam for code',
    '@all-contributors[bot] please add @jakebolam for code',
    'Thanks! `@all-contributors` is documented here: @all-contributors please add @jakebolam for doc',
    'Example:\n```\nnot a command\n```\n@all-contributors please add @jakebolam for code',
  ])('recognizes a mention in prose: %s', (commentBody) => {
    expect(isMessageForApp(createContext(commentBody))).toBe(true);
  });

  test.each([
    '`@all-contributors please add @jakebolam for code`',
    '``Use `@all-contributors` to add a contributor``',
    '```\n@all-contributors please add @jakebolam for code\n```',
    '```markdown\n@all-contributors please add @jakebolam for code\n```',
    '~~~\n@all-contributors please add @jakebolam for code\n~~~',
    '> @all-contributors please add @jakebolam for code',
    '> > @all-contributors please add @jakebolam for code',
  ])('ignores a mention in a code block or quote block: %s', (commentBody) => {
    expect(isMessageForApp(createContext(commentBody))).toBe(false);
  });
});
