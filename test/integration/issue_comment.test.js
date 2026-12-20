import Stream from 'stream';

import nock from 'nock';
import pino from 'pino';
import { Probot, ProbotOctokit } from 'probot';
import { beforeEach, describe, expect, test } from 'vitest';

import app from '../../app.js';
// fixtures
import gitCreateRefdata from '../fixtures/git.createRef.json';
import gitGetRefdata from '../fixtures/git.getRef.json';
import issueCommentCreatedByAppPayload from '../fixtures/issue_comment.created-by-app.json';
import issueCommentCreatedMultipleContributorsPayload from '../fixtures/issue_comment.created-multiple-contributors.json';
import issueCommentCreatedNotForAppPayload from '../fixtures/issue_comment.created-not-for-app.json';
import issueCommentCreatedPayloadUnknownContribution from '../fixtures/issue_comment.created-unknown-contribution.json';
import issueCommentCreatedExistContributorPayload from '../fixtures/issue_comment.created.exist-contributor.json';
import issueCommentCreatedPayload from '../fixtures/issue_comment.created.json';
import issueCommentCreatedSecondCommentPayload from '../fixtures/issue_comment.created.second-comment.json';
import issueCommentCreatedPayloadUnknownIntention from '../fixtures/issue_commented.created.unknown-intention.json';
import pullsCreatedata from '../fixtures/pulls.create.json';
import pullsListOpenBotPrData from '../fixtures/pulls.list.open-bot-pr.json';
import reposGetContentsAllContributorsRCdata26files from '../fixtures/repos.getContents.all-contributorsrc-26-files.json';
import reposGetContentsAllContributorsRCdataInvalidSyntax from '../fixtures/repos.getContents.all-contributorsrc-invalid-syntax.json';
import reposGetContentsAllContributorsRCdataSkipCiFalse from '../fixtures/repos.getContents.all-contributorsrc-skip-ci-false.json';
import reposGetContentsAllContributorsRCdataWithJane from '../fixtures/repos.getContents.all-contributorsrc-with-jane.json';
import reposGetContentsAllContributorsRCdata from '../fixtures/repos.getContents.all-contributorsrc.json';
import reposGetContentsREADMEMDdata from '../fixtures/repos.getContents.README.md.json';
import reposUpdateFiledata from '../fixtures/repos.updateFile.json';
import usersGetByUsernameGr2mData from '../fixtures/users.getByUsername.gr2m.json';
import usersGetByUsernameJakeBolamdata from '../fixtures/users.getByUsername.jakebolam.json';
import usersGetByUsernameTenshiamdData from '../fixtures/users.getByUsername.tenshiamd.json';
import usersGetByUsernameNoBlogAndNameData from '../fixtures/users.getByUsername.without-name-and-blog.json';

/**
 * Decode a base64 JSON file body, such as a fixture or a request to the contents API.
 *
 * @param {{ content: string }} file - An object whose content is base64-encoded JSON.
 * @returns {object} The parsed JSON.
 */
function decodeContent(file) {
  return JSON.parse(Buffer.from(file.content, 'base64').toString());
}

let output = [];
const streamLogsToOutput = new Stream.Writable({ objectMode: true });
streamLogsToOutput._write = (object, encoding, done) => {
  const { pid, time, hostname, ...data } = JSON.parse(object);
  output.push(data);
  done();
};

const Octokit = ProbotOctokit.defaults({
  log: pino(streamLogsToOutput),
  // Disable throttling & retrying requests for easier testing
  retry: { enabled: false },
  throttle: { enabled: false },
});

nock.disableNetConnect();

describe('issue_comment event', () => {
  let probot;

  beforeEach(async () => {
    output = [];
    probot = new Probot({
      githubToken: 'test',
      Octokit,
      log: pino(streamLogsToOutput),
    });

    await probot.load(app);
  });

  test('Happy path, add correct new contributor', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return gitCreateRefdata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Happy path, add correct new contributor, no allcontributors file (repo needs init first)', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(404)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return gitCreateRefdata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(404)

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Fail path, no readme file (configuration error)', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(404)

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Fail path, empty repository (no commits)', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(409, { message: 'Git Repository is empty.' })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Fail path, no such user', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)
      .get('/users/jakebolam')
      .reply(404)

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Fail path, Unknown user intention', async () => {
    const mock = nock('https://api.github.com')
      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayloadUnknownIntention,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Fail path, Unknown error (e.g. Network is dead, service down etc, our code is bad) crashes and sends error message', async () => {
    /*const mock =*/ nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(500)

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    try {
      await probot.receive({
        name: 'issue_comment',
        id: '1',
        payload: issueCommentCreatedPayload,
      });
      throw new Error('should not resolve');
    } catch (error) {
      expect(error instanceof Error).toBeTruthy();
    }

    // TODO: there is some race condition here. The assertion below fails,
    //       but only when all tests are run. It passes when this test is run in isolation
    // expect(mock.activeMocks()).toStrictEqual([]);

    // Normalize output before comparing
    delete output[0].err.stack;
    delete output[0].err.request.headers['user-agent'];
    delete output[0].err.request.headers['x-github-delivery'];

    expect(output).toMatchSnapshot('logs');
  });

  test('Happy path, add correct new contributor, but branch exists', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(200, gitGetRefdata)

      // no open PR for the existing branch, so it is stale
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({
        state: 'open',
        head: 'all-contributors:all-contributors/add-contributors',
      })
      .reply(200, [])

      // stale branch is deleted
      .delete(
        `/repos/all-contributors/all-contributors-bot/git/refs/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(204)

      // then everything is read from the default branch
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      // and the branch is recreated from the default branch
      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return gitCreateRefdata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test("Happy path, someone else's PR is open on the bot's branch, so the bot uses a numbered branch", async () => {
    const takenBranch = 'all-contributors/add-contributors';
    const nextBranch = 'all-contributors/add-contributors-2';

    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      // The bot's branch name exists, with an open PR the bot didn't open
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(200, gitGetRefdata)

      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', head: `all-contributors:${takenBranch}` })
      .reply(200, [{ number: 5, user: { login: 'jane' } }])

      // So it tries the next name, which is free
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors-2`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, async (request) => {
        expect((await request.json()).ref).toBe(`refs/heads/${nextBranch}`);
        return gitCreateRefdata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        expect((await request.json()).branch).toBe(nextBranch);
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect((await request.json()).branch).toBe(nextBranch);
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      // A new PR is opened from the numbered branch; jane's PR is left alone
      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        expect((await request.json()).head).toBe(nextBranch);
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200);

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    // No DELETE or PATCH was mocked, so jane's branch and PR were not touched
    expect(mock.activeMocks()).toStrictEqual([]);
  });

  test('Happy path, a request for a different person is added to the open bot PR', async () => {
    // The open bot PR's branch already adds jane, from an earlier request
    const [openBotPullRequest] = pullsListOpenBotPrData;
    const openBotBranch = openBotPullRequest.head.ref;

    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, pullsListOpenBotPrData)

      // Files are read from the open PR's branch, not the default branch
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc')
      .query({ ref: openBotBranch })
      .reply(200, reposGetContentsAllContributorsRCdataWithJane)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md')
      .query({ ref: openBotBranch })
      .reply(200, reposGetContentsREADMEMDdata)

      // Both commits go to the open PR's branch, and the config keeps jane
      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        const body = await request.json();
        expect(body.branch).toBe(openBotBranch);
        const logins = decodeContent(body).contributors.map((c) => c.login);
        expect(logins).toContain('jane');
        expect(logins).toContain('jakebolam');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect((await request.json()).branch).toBe(openBotBranch);
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      // The bot updates the open PR directly: no create attempt, no second lookup
      .patch('/repos/all-contributors/all-contributors-bot/pulls/1')
      .reply(200, async (request) => {
        expect((await request.json()).body).toContain('@jakebolam');
        return {};
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect((await request.json()).body).toContain(openBotPullRequest.html_url);
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    // No new branch was created: nock would fail on an unmocked POST /git/refs
    expect(mock.activeMocks()).toStrictEqual([]);
  });

  test('Happy path, second comment adds a new type for existing contributor to an existing PR if it is open.', async () => {
    // The default branch before this PR: jakebolam doesn't have `code` yet,
    // because the first comment's request (already on the PR branch) added it
    const defaultBranchConfig = decodeContent(reposGetContentsAllContributorsRCdata);
    defaultBranchConfig.contributors[0].contributions = ['ideas', 'infra', 'test'];
    const reposGetContentsDefaultBranchRCdata = {
      ...reposGetContentsAllContributorsRCdata,
      content: Buffer.from(JSON.stringify(defaultBranchConfig, null, 2)).toString('base64'),
    };

    const deleteScope = nock('https://api.github.com')
      .delete(
        '/repos/all-contributors/all-contributors-bot/git/refs/heads%2Fall-contributors%2Fadd-contributors',
      )
      .reply(204);
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [
        {
          number: 1,
          html_url: 'https://github.com/all-contributors/all-contributors-bot/pull/1',
          body: 'This pull request was opened by the all-contributors bot. It adds:\n\n- @jakebolam for code ([requested by @jakebolam](https://github.com/all-contributors/all-contributors-bot/pull/1#issuecomment-1))\n\n[skip ci]',
          head: {
            ref: 'all-contributors/add-contributors',
            repo: { full_name: 'all-contributors/all-contributors-bot' },
          },
          user: { login: 'allcontributors[bot]' },
        },
      ])

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc')
      .query({ ref: 'all-contributors/add-contributors' })
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md')
      .query({ ref: 'all-contributors/add-contributors' })
      .reply(200, reposGetContentsREADMEMDdata)

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsDefaultBranchRCdata)

      // The bot updates the open PR's title and body
      .patch('/repos/all-contributors/all-contributors-bot/pulls/1')
      .reply(200, async (request) => {
        const body = await request.json();
        // The title covers both comments: code (first) and review (this one)
        expect(body.title).toContain('code');
        expect(body.title).toContain('review');
        expect(body).toMatchSnapshot('request body');
        return {};
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedSecondCommentPayload,
    });
    expect(deleteScope.isDone()).toBe(false);
    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
    nock.cleanAll();
  });

  test('PR body lists only new types when the contributor already has a requested one', async () => {
    // jakebolam already has `code` in the fixture config, so only `review` is new
    const payload = structuredClone(issueCommentCreatedPayload);
    payload.comment.body = '@all-contributors please add jakebolam for code and review';

    let pullRequest;
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, gitCreateRefdata)

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, reposUpdateFiledata)

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, reposUpdateFiledata)

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        pullRequest = await request.json();
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200);

    await probot.receive({ name: 'issue_comment', id: '1', payload });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(pullRequest.title).toContain('add jakebolam as a contributor for review');
    expect(pullRequest.body).toContain('- @jakebolam for review (');
  });

  test('Fail path, add existing contributor with already exist contribution type', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedExistContributorPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('.all-contributorsrc has 26 files', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata26files)

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('invalid .all-contributorsrc', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdataInvalidSyntax)

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('User has no name and blog', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameNoBlogAndNameData)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return gitCreateRefdata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('skipCi=false', async () => {
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdataSkipCiFalse)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return gitCreateRefdata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdataSkipCiFalse)

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Unknown contribution', async () => {
    const mock = nock('https://api.github.com')
      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayloadUnknownContribution,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Comment is by app itself', async () => {
    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedByAppPayload,
    });
  });

  test('Comment is not for app', async () => {
    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedNotForAppPayload,
    });
  });

  test('Happy path, add correct new multiple contributors', async () => {
    // One comment adds two people: expect one branch, one write per file and one PR
    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/tenshiamd')
      .reply(200, usersGetByUsernameTenshiamdData)

      .get('/users/gr2m')
      .reply(200, usersGetByUsernameGr2mData)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return gitCreateRefdata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        const body = await request.json();
        const config = Buffer.from(body.content, 'base64').toString();
        expect(config).toContain('"login": "tenshiamd"');
        expect(config).toContain('"login": "gr2m"');
        expect(body).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedMultipleContributorsPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output).toMatchSnapshot('logs');
  });

  test('Mixed path, one new contributor and one who already has the type', async () => {
    // jakebolam already has `code` in the fixture config; gr2m is new
    const payload = structuredClone(issueCommentCreatedExistContributorPayload);
    payload.comment.body =
      '@all-contributors please add jakebolam for code. please add gr2m for design';

    const mock = nock('https://api.github.com')
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({ state: 'open', per_page: '100' })
      .reply(200, [])

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-contributors`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/users/gr2m')
      .reply(200, usersGetByUsernameGr2mData)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=main')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmain`)
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, gitCreateRefdata)

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, async (request) => {
        const body = await request.json();
        const config = Buffer.from(body.content, 'base64').toString();
        expect(config).toContain('"login": "gr2m"');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, reposUpdateFiledata)

      // Default branch config, read to build the PR title
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=main')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, async (request) => {
        const body = await request.json();
        // Only the new person is in the PR
        expect(body.title).toContain('add gr2m as a contributor');
        expect(body.body).not.toContain('- @jakebolam for');
        return pullsCreatedata;
      })

      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200, async (request) => {
        const body = (await request.json()).body;
        expect(body).toContain('@jakebolam already contributed before to code');
        expect(body).toContain('Adding @gr2m for design');
        expect(body).toContain('for these changes!');
      });

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
    expect(output.map((line) => line.msg)).toEqual([
      'jakebolam already has code',
      'gr2m added for design',
    ]);
  });
});
