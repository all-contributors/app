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
Netlify functions take a web `Request` and return a `Response`, so we can use `createWebMiddleware` from `@octokit/webhooks` for this, which Probot already uses under the hood.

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
```

The function sets its own path, which matches the path we use on Vercel, so we don't need a redirect for it.

We're not using Probot's AWS Lambda adapter, because Netlify is [retiring functions that export a Lambda-style `handler`](https://answers.netlify.com/t/deprecating-lambda-compatibility-mode/162944) in 2027.

### 2. Add a `netlify.toml`

We can store deploy config locally in the repo, rather than it being only in the Netlify UI.
Here's roughly what I'd include:

```toml
[build]
publish = "public"
functions = "netlify/functions"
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
We'll keep this app after the migration, for testing what's in `main` before a release.

#### Audit Existing Apps and Repos

Previous maintainers may have already set up some of this, so let's check what's there before creating anything new.

1. List the GitHub Apps owned by the organization, and any repos that were used for testing.
2. For each one, decide whether to reuse it, keep it, or remove it. Confirm that nothing still uses it before removing it.
3. Document what we keep, and what it's for.

#### Set Up the Test App

If the audit turns up an app or repo that we can reuse, use that instead of creating a new one.

1. Create a new repo to test with (just a README.md is fine)
1. Create the new app
1. Set the appropriate permissions and event subscription
1. Set the webhook URL to `https://<site>.netlify.app/api/github/webhooks`
1. Install it only for the new repo we just created (not all repos).

#### Configure Environment Variables

While testing with the test app, our Probot application needs four environment variables:

| Variable       | Purpose                                                                    |
| -------------- | -------------------------------------------------------------------------- |
| APP_ID         | Identifies your GitHub App                                                 |
| PRIVATE_KEY    | Authenticates the application with GitHub                                  |
| WEBHOOK_SECRET | Validates incoming webhook requests                                        |
| BOT_LOGIN      | Lets the bot recognize its own comments and PRs when it isn't the prod app |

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

Add the four Environment Variables to the Netlify site

1. `APP_ID`: copied from the test GH App
2. `PRIVATE_KEY`: the entire contents of the `.pem` file you downloaded
3. `WEBHOOK_SECRET`: the secret you generated in the last step
4. `BOT_LOGIN`: the test app's slug followed by `[bot]`, such as `my-test-app[bot]`

Then trigger a new deploy.
Netlify only applies environment variable changes to new deploys.

### 5. Set Up Release Process

I'm proposing a staged release flow.
The idea is that we'd have Netlify's integration using `release` as the production deploy branch, instead of `main`.
`release` should only ever have commits from `main` never been anything someone works out of directly.
When a user-facing change is merged to `main`, it would trigger a Release Please PR, similar to how we have in the `cli` repo.

That release PR would accumulated changes as work progresses. And when we merge the PR, a release is cut.
At that point a job in the release workflow takes the commit that was tagged for release, and fast-forward merges it into `release`.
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

#### Create New Release Workflow

Replace the current `release.yml`, which uses semantic-release, with a Release Please workflow.
This workflow should look very similar to the one in `cli`, but with a promotion job in place of the package publishing job.
The Release Please manifest should start from the app's latest released version.

#### Add a Promotion Job

Add a promotion job to `release.yml`, in the same position as the `publish` job in `cli`.
It depends on the Release Please job, and only runs when that job has created a release.
It checks out the commit that was tagged by the release, and then fast-forward merges it into `release`.
It'll need to generate a token for A.C. Slater to perform these actions.
And since A.C. Slater is on the bypass list, it'll be able to perform the promotion, and no one else.

This job should also be gated by the Production Release environment we created earlier.
That way, the promotion will always require a Maintainer's approval.

#### Update A.C. Slater's Permissions (Only if Needed)

A.C. Slater already has `contents: write`, which may be all that the promotion needs.
Releases can include commits that change files in `.github/workflows`, though, and GitHub can reject those pushes from an app without the `workflows` permission.

Try promoting a release that includes a workflow change first.
Only if GitHub rejects the push because of the missing permission:

1. Add `workflows: write` to the A.C. Slater app's repository permissions.
2. Have an org owner approve the updated permissions on the installation.
3. Request `workflows: write`, along with `contents: write`, when the promotion job generates its token.

### 6. Switch the Production Branch to `release`

Up to this point, Netlify has been using `main` as the production branch.
Now that we have a `release` branch and a way to promote to it, we switch the production branch to `release`.
After that, only promoted releases deploy to production, and `main` is treated like a preview branch.

| Branch    | Netlify context | GitHub App                      | URL                                |
| --------- | --------------- | ------------------------------- | ---------------------------------- |
| `release` | Production      | Prod app (after the switchover) | `https://<site>.netlify.app`       |
| `main`    | Branch deploy   | Test app                        | `https://main--<site>.netlify.app` |

#### Change the Production Branch

In the site's **Branches and deploy contexts** settings:

1. Change the production branch from `main` to `release`.
2. Turn on branch deploys for `main` only.

#### Move the Test App to `main`

1. Change `APP_ID`, `PRIVATE_KEY`, `WEBHOOK_SECRET`, and `BOT_LOGIN` so that the test app's values are only set for the `main` branch, and not for any other deploy context.
2. Change the test app's webhook URL to `https://main--<site>.netlify.app/api/github/webhooks`.

The production context won't have any credentials until the switchover.
Until then, the production function fails on startup with `appId option is required`, so its endpoint returns errors.
That's expected, and doesn't mean the deployment is broken. Nothing sends traffic to it yet.

#### Verify

1. Trigger new deploys of both `release` and `main`, so that they pick up the changes.
2. Confirm that the published production deploy is from `release`.
3. Confirm that the test app still responds to a comment in the test repo.
4. Merge something to `main`, and confirm that it does _not_ change the production deploy.
5. Promote a release, and confirm that it does.

### 7. Prod Switchover

This is the step where we could potentially impact users.
Here we'll cut over the production app to send traffic to Netlify instead of Vercel.
The test app and its values for `main` aren't touched.

#### Prepare the Production Deploy

Generate a new GitHub App private key from the prod app:

1. Go to [GitHub Developer settings](https://github.com/organizations/all-contributors/settings/apps)
2. Select the prod app.
3. Open Credentials.
4. Click the Key pairs tab.
5. Create a new key. Leave the existing keys alone, since Vercel is still using one of them.
6. Download the resulting `.pem` file.
7. Store it securely (don't commit it to the repo!).

Generate a new webhook secret (`openssl rand -hex 32`), but don't add it to the prod app yet.

Add values for these three Environment Variables in Netlify, for the **Production** deploy context only. Leave the test app's values for `main` as they are.

1. `APP_ID`: copied from the prod GH App
2. `PRIVATE_KEY`: the entire contents of the `.pem` file you downloaded
3. `WEBHOOK_SECRET`: the secret you just generated

Leave `BOT_LOGIN` unset for Production, so it uses the default of `allcontributors[bot]`.

Then trigger a new production deploy, and wait for it to be published.
Netlify only applies environment variable changes to new deploys, so without this the function won't have the credentials.

#### Verify Before Switching

1. Send a `ping` event signed with the new secret to `https://<site>.netlify.app/api/github/webhooks`, and confirm that it returns a 200.
2. Send one with a bad signature, and confirm that it's rejected.
3. Confirm that the new private key can authenticate as the prod app (`GET /app` with a JWT signed by the key).

#### Switch

In the Webhook section of the prod app's General settings, change both of these, and save them together:

1. **Webhook URL**: from the `vercel.app` address to `https://<site>.netlify.app/api/github/webhooks`
2. **Webhook secret**: the new secret

Saving is what effectively cuts over to the new environment.

> [!CAUTION]
> This is also the point of no return.
> Since we don't have access to the Vercel deployment or the value that's currently set as the webhook secret, once we replace it, we can't make it back to the original Vercel deploy.
> If something goes wrong after this, we fix it on Netlify, either with a new release or by re-publishing an earlier deploy that has the prod credentials.
>
> Don't re-publish anything older than the production deploy we made in this step.
> Older deploys have either no credentials or the test app's, so they can't handle the prod app's webhooks.
> That means there's no earlier version to go back to until we've shipped another release, so before then, the fix is a new release.

#### Verify After Switching

1. Comment on an issue in a repo that uses the prod app, and confirm that the bot responds.
2. Watch the prod app's recent deliveries (Advanced settings) for failures.
3. Redeliver any that failed. GitHub doesn't retry them automatically, and they can only be redelivered for 3 days.

### 8. Cleanup

#### Uninstall the Vercel App

We no longer need the Vercel App installed for the organization.
An org admin uninstalls the app.

#### Revoke the Old Private Keys

The original Vercel deployment still has a private key for the prod app, and we don't control that deployment.
Until the key is revoked, whoever does can still act as the app on every repo it's installed on.

Once the Netlify deployment has been stable for a few days:

1. Open the prod app's private keys in its settings.
2. Identify the key that Netlify uses, by comparing its fingerprint with the `.pem` file.
3. Delete every other key.
4. Confirm that the bot still responds to a comment.

#### Cleanup Vercel Code

1. Remove `api/github/webhooks.js`
2. Remove the `api/github/webhooks.js` entry from `knip.config.ts`
3. Remove `.vercel` from `.gitignore`.
4. Remove the "Powered by Vercel" badge from `README.md`, and delete `public/powered-by-vercel.svg`

#### Delete the `master` Branch

`master` only exists because it's the branch that Vercel deploys to production.
Once the switchover is done and the Vercel App is uninstalled:

1. Delete the "Branch protection for master" ruleset, since it blocks deleting the branch.
2. Delete the `master` branch.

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
9. Create new `release` workflow ([#800](https://github.com/all-contributors/app/issues/800))
10. Add promotion job to the `release` workflow ([#799](https://github.com/all-contributors/app/issues/799))
11. Switch the Netlify production branch to `release` ([#833](https://github.com/all-contributors/app/issues/833))
12. Prod switchover ([#801](https://github.com/all-contributors/app/issues/801))
13. Uninstall Vercel app and revoke old private keys ([#802](https://github.com/all-contributors/app/issues/802))
14. Cleanup Vercel code and the `master` branch ([#803](https://github.com/all-contributors/app/issues/803))
15. Update documentation ([#804](https://github.com/all-contributors/app/issues/804))
