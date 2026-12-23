import { BOT_LOGIN } from './bot-login.js';
import { readIssueComment } from './webhook-payload-fields.js';

/**
 * Check whether the comment was written by the bot itself, so it doesn't reply to itself.
 *
 * @param {import('probot').Context} context - The Probot context for the webhook event.
 * @returns {boolean} True if the comment's author is the bot.
 */
export default function isMessageByApp(context) {
  return readIssueComment(context.payload).senderLogin === BOT_LOGIN;
}
