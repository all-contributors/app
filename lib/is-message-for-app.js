import { readIssueComment } from './webhook-payload-fields.js';

/**
 * Remove fenced code blocks and quote blocks from Markdown.
 *
 * @param {string} markdown
 * @returns {string}
 */
function stripBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  const result = [];
  let fence;

  for (const line of lines) {
    if (fence) {
      const closingFence = line.match(/^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closingFence &&
        closingFence[1][0] === fence[0] &&
        closingFence[1].length >= fence.length
      ) {
        fence = null;
      }
      continue;
    }

    const openingFence = line.match(/^[ \t]{0,3}(`{3,}|~{3,})(.*)$/);
    if (openingFence && !(openingFence[1][0] === '`' && openingFence[2].includes('`'))) {
      fence = openingFence[1];
      continue;
    }

    if (/^[ \t]{0,3}>/.test(line)) {
      continue;
    }

    result.push(line);
  }

  return result.join('\n');
}

/**
 * Remove inline code spans from Markdown.
 *
 * @param {string} markdown
 * @returns {string}
 */
function stripInlineCode(markdown) {
  let result = '';
  let index = 0;

  while (index < markdown.length) {
    const openingIndex = markdown.indexOf('`', index);
    if (openingIndex === -1) {
      result += markdown.slice(index);
      break;
    }

    let tickCount = 0;
    while (markdown[openingIndex + tickCount] === '`') {
      tickCount++;
    }

    const delimiter = '`'.repeat(tickCount);
    let closingIndex = markdown.indexOf(delimiter, openingIndex + tickCount);
    while (
      closingIndex !== -1 &&
      (markdown[closingIndex - 1] === '`' || markdown[closingIndex + tickCount] === '`')
    ) {
      closingIndex = markdown.indexOf(delimiter, closingIndex + tickCount);
    }

    if (closingIndex === -1) {
      result += markdown.slice(index, openingIndex + tickCount);
      index = openingIndex + tickCount;
      continue;
    }

    result += `${markdown.slice(index, openingIndex)} `;
    index = closingIndex + tickCount;
  }

  return result;
}

/**
 * @param {import('probot').Context}
 */
export default function isMessageForApp(context) {
  const message = stripInlineCode(stripBlocks(readIssueComment(context.payload).commentBody));
  return /@all-?contributors(\[bot\])?\s/.test(message.toLowerCase());
}
