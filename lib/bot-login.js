/**
 * The bot's GitHub login, used to spot its own comments and the PRs it opened.
 *
 * Production leaves BOT_LOGIN unset. To test with your own GitHub App, set
 * BOT_LOGIN in .env to that app's login, such as `my-test-app[bot]`.
 */
export const BOT_LOGIN = process.env.BOT_LOGIN || 'allcontributors[bot]';
