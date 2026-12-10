import { KnipConfig } from 'knip';

const config: KnipConfig = {
  entry: ['api/github/webhooks.js'],
  treatConfigHintsAsErrors: true,
};

export default config;
