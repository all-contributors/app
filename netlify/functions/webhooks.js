import { withLambda } from '@netlify/aws-lambda-compat';
import { createLambdaFunction, createProbot } from '@probot/adapter-aws-lambda-serverless';

import app from '../../app.js';

export default withLambda(
  createLambdaFunction(app, {
    probot: createProbot(),
  }),
);
