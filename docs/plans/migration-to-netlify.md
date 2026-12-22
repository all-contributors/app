# Migration to Netlify

- **Date:** 2026-12-06
- **Tracking Issue:** [#744](https://github.com/all-contributors/app/issues/744)

This lays out a plan for us to move the deployment of the All Contributors app from our current Vercel-hosted instance to a Netlify-hosted one.

## Background

The new maintainer team never was able to get access / control of the original Vercel deployment.
So, we're fairly blind to how the current deployment of the application is doing.
This creates a huge risk for us, and one that we need to find a solution for.

Our website is currently being hosted by Netlify under their Open Source plan.
We're hardly using any of our monthly credit allotment.
Netlify Functions would be able to serve our webhook needs in the same way that Vercel's serverless functions do.

## Additional Goals

Here are a list of additional goals for the project:

- The migration path should be non-disruptive and seamless. We should aim to migrate to Netlify alongside our current Vercel deployment, without causing a disruption to users while we build it out.
- User's should not have to re-install our app once we've deployed to the new environment.
- We should be able to control the timing of a release, similar to how we do with our package publishing. A deploy shouldn't happen immediately after we merge a change to `main`.

## Migration Steps

### 1. Create a New Netlify Function

This change will introduce the Netlify equivalent of our current `webhooks.js`.
Since Netlify looks for their functions in a different place, we'll be able to store each implementation side-by-side.

Netlify's functions would go in `netlify/functions/webhooks.js`.
Since Netlify deploys are hosted in AWS, we can use the probot aws lambda adapter for this (`@probot/adapter-aws-lambda-serverless`).

```text
all-contributors/app/
├── netlify/
│   └── functions/
│       └── webhooks.js
├── api/
│   └── github/
│       └── webhooks/
│           └── index.js
├── app.js
├── package.json
├── pnpm-lock.yaml
└── netlify.toml (_maybe_)
```

This would be the code (roughly):

```js
import { createLambdaFunction, createProbot } from '@probot/adapter-aws-lambda-serverless';

import app from '../../app.js';

export const handler = createLambdaFunction(app, {
  probot: createProbot(),
});
```

### 2. Add a `netlify.toml`

We can store deploy config locally in the repo, rather than it being only in the Netlify UI.
Here's roughly what I'd include:

```toml
[build]
publish = "public"
functions = "netlify/functions"

# Map to the old location for backwards compatibility
[[redirects]]
from = "/api/github/webhooks"
to = "/.netlify/functions/webhooks"
status = 200
```

- publish = `"public"` preserves the existing public assets.
- functions = `"netlify/functions"` explicitly identifies where Netlify should look for our serverless functions.

### 3. Create the Netlify Site

This all happens on the Netlify side, to set up a new connection to our repo.

#### Create the Site

1. Sign in to Netlify.
2. Select **Add new project**.
3. Choose **Import an existing project**.
4. Select GitHub as your provider.
5. Authorize Netlify to access the `all-contributors/app` repository.
6. Select the repository.

#### Configure the Deployment Settings

| Setting             | Value             |
| ------------------- | ----------------- |
| Branch to deploy    | main              |
| Base directory      | Leave empty       |
| Build command       | Leave empty       |
| Publish directory   | public            |
| Functions directory | netlify/functions |

The `netlify.toml` file we created should supply the publish and functions directories automatically.

#### Configure Node.js

Under "Dependency management" update `Node.js` to 24.x (our current `engines` definition).

#### Trigger the First Deployment

Go ahead and deploy.

At this point, the site may deploy successfully, but the GitHub App won't be sending traffic there yet because we haven't configured its credentials or changed the webhook URL.

This will allow us to work on it without impacting the Vercel deploy or any users.

### 4. Test with New GH App

We need to be able to test things out in a real GH app, before we switch users with the main app over.
So, let's set up a new test GH App in the organization to test with.

1. Create a new repo to test with (just a README.md is fine)
1. Create the new app
1. Set the appropriate permissions and event subscription
1. Install it only for the new repo we just created (not all repos).

#### Configure Environment Variables

Our Probot application needs three environment variables:

| Variable       | Purpose                                   |
| -------------- | ----------------------------------------- |
| APP_ID         | Identifies your GitHub App                |
| PRIVATE_KEY    | Authenticates the application with GitHub |
| WEBHOOK_SECRET | Validates incoming webhook requests       |

Generate a new GitHub App private key:

1. Go to [GitHub Developer settings](https://github.com/organizations/all-contributors/settings/apps)
2. Select the test app.
3. Open Credentials.
4. Click the Key pairs tab.
5. Create a new key.
6. Download the resulting `.pem` file.
7. Store it securely (don't commit it to the repo!).

Generate webhook secret

1. Generate a new random secret (`openssl rand -hex 32`)
2. Open the test app's General settings
3. Scroll down to the Webhook section
4. Add the new secret

Add the three Environment Variables to the Netlify deployment

1. `APP_ID`: copied from the test GH App
2. `PRIVATE_KEY`: the entire contents of the `.pem` file you downloaded
3. `WEBHOOK_SECRET`: the secret you generated in the last step

### 5. Set Up Release Process

I'm proposing a staged release flow.
The idea is that we'd have Netlify's integration using `release` as the production deploy branch, instead of `main`.
`release` should only ever have commits from `main` never been anything someone works out of directly.
When a user-facing change is merged to `main`, it would trigger a Release Please PR, similar to how we have in the `cli` repo.

That release PR would accumulated changes as work progresses. And when we merge the PR, a release is cut.
At that point a workflow takes the commit that was tagged for release, and fast-forward merges it into `release`.
That will then trigger a deploy to Netlify that updates prod.

#### Create `release` Branch

Create a new branch from `main` titled `release`

#### Create Branch Protections for the `release` branch

Add the Branch Protections in the repo settings for the new branch.
Block all creations, updates, and deletions of new refs.
Add the A.C. Slater bot to the Bypass List

#### Create Production Environment

Create a new Environment for Production Release, and have it require 1 approval from the `maintainers` group.

> [!NOTE]
> **Question for the Group**
> Is this really necessary?
> If only a `maintainer` can merge the release PR, why do we then need maintainer approval again for the action to do its thing?

#### Create Workflow to Promote Releases

Create new workflow, `promote-release.yml`, that's triggered by a new release.
It checks out the commit that was tagged by the release, and then fast-forward merges it into `release`.
It'll need to generate a token for A.C. Slater to perform these actions.
And since A.C. Slater is on the bypass list, it'll be able to perform the promotion, and no one else.

This job should also be gated by the Production Release environment we created in the last step.
That way, the promotion will always require a Maintainer's approval.

#### Create New Release Workflow

Create a new Release workflow, `release.yml`.
This workflow should look very similar to the one in `cli`, but just without the package publishing job.

### 6. Prod Switchover

This is the step where we could potentially impact users.
Here we'll cut over the production app to send traffic to Netlify instead of Vercel.

We need to change the `APP_ID`, `WEBHOOK_SECRET`, and `PRIVATE_KEY` variables to be from the production app (it's still using the Test App's credentials).

From the prod app...

Generate a new GitHub App private key:

1. Go to [GitHub Developer settings](https://github.com/organizations/all-contributors/settings/apps)
2. Select the prod app.
3. Open Credentials.
4. Click the Key pairs tab.
5. Create a new key.
6. Download the resulting `.pem` file.
7. Store it securely (don't commit it to the repo!).

Generate new webhook secret

1. Generate a new random secret (`openssl rand -hex 32`)
2. Open the prod app's General settings
3. Scroll down to the Webhook section
4. Replace the webhook secret with our new one (but don't save!)

Update the three Environment Variables on the Netlify deployment

1. `APP_ID`: copied from the prod GH App
2. `PRIVATE_KEY`: the entire contents of the `.pem` file you downloaded
3. `WEBHOOK_SECRET`: the secret you generated in the last step

_Now_ save the webhook secret on the prod app.
This is what effectively cuts over to the new environment.

> [!CAUTION]
> This is also the point of no return.
> Since we don't have access to the Vercel deployment or the value that's currently set as the webhook secret, once we replace it, we can't make it back to the original Vercel deploy.

### 7. Cleanup

#### Uninstall the Vercel App

We no longer need the Vercel App installed for the organization.
An org admin uninstalls the app.

#### Cleanup Vercel Code

1. Remove `api/github/webhooks.js`
2. Remove `.vercel` from `.gitignore`.

#### Update documentation

1.  Look for any mention of Vercel in the Website documentation and update, as needed
2.  Update docs within this repo to reflect the current state.

## Issue Breakdown

1. Add this plan to the repo ([#790](https://github.com/all-contributors/app/issues/790))
2. Create new Netlify function ([#791](https://github.com/all-contributors/app/issues/791))
3. Add a `netlify.toml` ([#792](https://github.com/all-contributors/app/issues/792))
4. Create the Netlify site ([#793](https://github.com/all-contributors/app/issues/793))
5. Create New Test GH App ([#794](https://github.com/all-contributors/app/issues/794))
6. Test Deploy with Test App ([#795](https://github.com/all-contributors/app/issues/795))
7. Create `release` branch ([#796](https://github.com/all-contributors/app/issues/796))
8. Create new production environment ([#797](https://github.com/all-contributors/app/issues/797))
9. Create `promote-release` workflow ([#799](https://github.com/all-contributors/app/issues/799))
10. Create new `release` workflow ([#800](https://github.com/all-contributors/app/issues/800))
11. Prod switchover ([#801](https://github.com/all-contributors/app/issues/801))
12. Uninstall Vercel app ([#802](https://github.com/all-contributors/app/issues/802))
13. Cleanup Vercel code ([#803](https://github.com/all-contributors/app/issues/803))
14. Update documentation ([#804](https://github.com/all-contributors/app/issues/804))
