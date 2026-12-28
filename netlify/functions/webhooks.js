import { createWebMiddleware } from '@octokit/webhooks';
import { createProbot } from 'probot';

import app from '../../app.js';

const probot = createProbot();
await probot.load(app);

export default createWebMiddleware(probot.webhooks, {
  path: '/api/github/webhooks',
  log: probot.log,
  // Wait for the bot to finish. By default this replies after 9 seconds,
  // and Netlify could then stop the function mid-request.
  timeout: 55_000,
});

// Netlify reads this at build time, so the path has to be a literal
export const config = { path: '/api/github/webhooks' };
