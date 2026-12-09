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
import issueCommentCreatedPayloadUnknownIntention from '../fixtures/issue_commented.created.unknown-intention.json';
import pullsCreatedata from '../fixtures/pulls.create.json';
import reposGetContentsAllContributorsRCdata26files from '../fixtures/repos.getContents.all-contributorsrc-26-files.json';
import reposGetContentsAllContributorsRCdataInvalidSyntax from '../fixtures/repos.getContents.all-contributorsrc-invalid-syntax.json';
import reposGetContentsAllContributorsRCdataSkipCiFalse from '../fixtures/repos.getContents.all-contributorsrc-skip-ci-false.json';
import reposGetContentsAllContributorsRCdata from '../fixtures/repos.getContents.all-contributorsrc.json';
import reposGetContentsREADMEMDdata from '../fixtures/repos.getContents.README.md.json';
import reposUpdateFiledata from '../fixtures/repos.updateFile.json';
import usersGetByUsernameGr2mData from '../fixtures/users.getByUsername.gr2m.json';
import usersGetByUsernameJakeBolamdata from '../fixtures/users.getByUsername.jakebolam.json';
import usersGetByUsernameTenshiamdData from '../fixtures/users.getByUsername.tenshiamd.json';
import usersGetByUsernameNoBlogAndNameData from '../fixtures/users.getByUsername.without-name-and-blog.json';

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
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=master')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmaster`)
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

  test('Initializes contributor markers when config exists but README is not set up', async () => {
    const readmeWithoutContributorMarkers = {
      ...reposGetContentsREADMEMDdata,
      content: Buffer.from(
        '# Example project\n\n[![All Contributors](https://img.shields.io/badge/all_contributors-0-orange.svg)](#contributors-)\n',
      ).toString('base64'),
      sha: 'readme-sha',
    };

    const mock = nock('https://api.github.com')
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
      .reply(200, reposGetContentsAllContributorsRCdata)
      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)
      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=master')
      .reply(200, readmeWithoutContributorMarkers)
      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmaster`)
      .reply(200, gitGetRefdata)
      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .reply(201, gitCreateRefdata)
      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .reply(200, reposUpdateFiledata)
      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .reply(200, async (request) => {
        const updatedReadme = Buffer.from((await request.json()).content, 'base64').toString();
        expect(updatedReadme).toContain('ALL-CONTRIBUTORS-LIST:START');
        expect(updatedReadme.match(/ALL-CONTRIBUTORS-LIST:START/g)).toHaveLength(1);
        expect(updatedReadme.match(/img\.shields\.io\/badge\/all_contributors-/g)).toHaveLength(1);
        return reposUpdateFiledata;
      })
      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(201, pullsCreatedata)
      .post('/repos/all-contributors/all-contributors-bot/issues/1/comments')
      .reply(200);

    await probot.receive({
      name: 'issue_comment',
      id: '1',
      payload: issueCommentCreatedPayload,
    });

    expect(mock.activeMocks()).toStrictEqual([]);
  });

  test('Happy path, add correct new contributor, no allcontributors file (repo needs init first)', async () => {
    const mock = nock('https://api.github.com')
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
      .reply(404)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=master')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmaster`)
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
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=master')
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

  test('Fail path, no such user', async () => {
    const mock = nock('https://api.github.com')
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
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
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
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
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(200, gitGetRefdata)

      // no open PR for the existing branch, so it is stale
      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({
        state: 'open',
        head: 'all-contributors:all-contributors/add-jakebolam',
      })
      .reply(200, [])

      // stale branch is deleted
      .delete(
        `/repos/all-contributors/all-contributors-bot/git/refs/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(204)

      // then everything is read from the default branch
      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=master')
      .reply(200, reposGetContentsREADMEMDdata)

      // and the branch is recreated from the default branch
      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmaster`)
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

  test('Happy path, add correct new contributor, but branch exists and PR is open', async () => {
    const mock = nock('https://api.github.com')
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(200, gitGetRefdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc')
      .query({ ref: 'all-contributors/add-jakebolam' })
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md')
      .query({ ref: 'all-contributors/add-jakebolam' })
      .reply(200, reposGetContentsREADMEMDdata)

      .get('/repos/all-contributors/all-contributors-bot/pulls')
      .query({
        state: 'open',
        head: 'all-contributors:all-contributors/add-jakebolam',
      })
      // called twice: once in setupRepository, once to get the existing PR's URL
      .times(2)
      .reply(200, [
        {
          html_url: 'https://github.com/all-contributors/all-contributors-bot/pull/1',
        },
      ])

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

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .reply(422, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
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

  test('Fail path, add existing contributor with already exist contribution type', async () => {
    const mock = nock('https://api.github.com')
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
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
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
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
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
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
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameNoBlogAndNameData)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=master')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmaster`)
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
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-jakebolam`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
      .reply(200, reposGetContentsAllContributorsRCdataSkipCiFalse)

      .get('/users/jakebolam')
      .reply(200, usersGetByUsernameJakeBolamdata)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=master')
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmaster`)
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
    const mock = nock('https://api.github.com')
      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-gr2m`,
      )
      .reply(404)

      .get(
        `/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fall-contributors%2Fadd-tenshiamd`,
      )
      .reply(404)

      .get('/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc?ref=master')
      .twice()
      .reply(200, reposGetContentsAllContributorsRCdata)

      .get('/users/gr2m')
      .reply(200, usersGetByUsernameGr2mData)

      .get('/users/tenshiamd')
      .reply(200, usersGetByUsernameTenshiamdData)

      .get('/repos/all-contributors/all-contributors-bot/contents/README.md?ref=master')
      .twice()
      .reply(200, reposGetContentsREADMEMDdata)

      .get(`/repos/all-contributors/all-contributors-bot/git/ref/heads%2Fmaster`)
      .twice()
      .reply(200, gitGetRefdata)

      .post(`/repos/all-contributors/all-contributors-bot/git/refs`)
      .twice()
      .reply(201, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return gitCreateRefdata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/.all-contributorsrc`)
      .twice()
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .put(`/repos/all-contributors/all-contributors-bot/contents/README.md`)
      .twice()
      .reply(200, async (request) => {
        expect(await request.json()).toMatchSnapshot('request body');
        return reposUpdateFiledata;
      })

      .post(`/repos/all-contributors/all-contributors-bot/pulls`)
      .twice()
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
});
