const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-blog-'));
process.env.BLOG_DB_PATH = path.join(temporaryDirectory, 'test.db');
process.env.BLOG_ADMIN_KEY = 'test-admin-key';
process.env.RESUME_PATH = path.join(temporaryDirectory, 'john-noriega-resume.pdf');

const { db, server, wss } = require('./index-ws');
let baseUrl;
const basicAdminHeader = `Basic ${Buffer.from('admin:test-admin-key').toString('base64')}`;

test('spectator endpoint rejects arbitrary prompts before loading the model', async () => {
  const response = await fetch(`${baseUrl}/api/spectator/move`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'hello' }),
  });
  assert.equal(response.status, 400);
});

test('external invitations isolate scouting and acknowledge one order at a time', async () => {
  const url = `${baseUrl}/api/arena`;
  const invite = () => fetch(`${url}/seats`, { method: 'POST' }).then(r => r.json());
  const { host, agent } = await invite();
  const other = await invite();
  const call = (route, token, body, method = body ? 'POST' : 'GET') => fetch(`${url}/${route}`, {
    method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const state = { viewpoint: 'bbs', seconds: 0 };
  assert.equal((await call('host', agent, { state })).status, 401);
  assert.equal((await call('agent', host)).status, 401);
  await call('host', host, { state });
  assert.equal((await (await call('agent', other.agent)).json()).state, undefined);
  assert.deepEqual((await (await call('agent', agent)).json()).state, state);
  for (const order of [{ action: 'claim' }, { action: 'attack', colony: 'jpm' }]) {
    assert.equal((await call('agent', agent, order)).status, 400);
  }
  const order = { action: 'villager' };
  const { id } = await (await call('agent', agent, order)).json();
  assert.equal((await call('agent', agent, order)).status, 409);
  assert.deepEqual((await (await call('host', host, { state })).json()).pending, { id, order });
  const result = { id, ok: true };
  await call('host', host, { state, result });
  assert.deepEqual((await (await call('agent', agent)).json()).result, result);
  await call('host', host, undefined, 'DELETE');
  assert.equal((await call('agent', agent)).status, 401);
});

before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  wss.clients.forEach((client) => client.terminate());
  await new Promise((resolve) => wss.close(resolve));
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  await new Promise((resolve, reject) => {
    db.close((error) => error ? reject(error) : resolve());
  });
  fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test('health endpoint reports that the server is available', async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('portfolio and resume are publicly available', async () => {
  const portfolio = await fetch(baseUrl);
  assert.equal(portfolio.status, 200);
  const html = await portfolio.text();
  assert.match(html, /<h1>John Noriega<\/h1>/);
  assert.ok(html.includes('href="/assets/john-noriega-resume.pdf"'));

  const resume = await fetch(`${baseUrl}/assets/john-noriega-resume.pdf`);
  assert.equal(resume.status, 200);
  assert.equal(resume.headers.get('cache-control'), 'no-cache');
  assert.equal(resume.headers.get('content-type'), 'application/pdf');
  assert.ok((await resume.arrayBuffer()).byteLength > 0);
});

test('public pages and the private dashboard load the same asset release', async () => {
  const releases = new Set();
  for (const page of ['/', '/projects', '/admin']) {
    const response = await fetch(baseUrl + page, {
      headers: page === '/admin' ? { authorization: basicAdminHeader } : {},
    });
    assert.equal(response.headers.get('cache-control'), page === '/admin' ? 'no-store' : 'no-cache');
    const html = await response.text();
    const assets = [...html.matchAll(/(?:href|src)="([^"]*\/assets\/[^"]+)"/g)];
    assert.ok(assets.some(([, url]) => url.endsWith('/site.css')));
    for (const [, url] of assets) {
      if (url === '/assets/john-noriega-resume.pdf') continue;
      assert.match(url, /^\/static\/[a-f0-9]+\/assets\//);
      releases.add(url.split('/')[2]);
      assert.equal((await fetch(baseUrl + url, { method: 'HEAD' })).status, 200);
    }
  }
  assert.equal(releases.size, 1);
});

test('the battlefield can load Three.js and its relative core import', async () => {
  const html = await (await fetch(baseUrl)).text();
  const loader = new URL(html.match(/src="([^"]+\/game\/load.js)"/)[1], baseUrl);
  const battlefield = await fetch(new URL('../battlefield.js', loader));
  const three = (await battlefield.text()).match(/from ['"]([^'"]+three\.module\.min\.js)['"]/);
  const entry = await fetch(new URL(three[1], battlefield.url));
  assert.equal(entry.url, new URL('../../three/three.module.min.js', loader).href);
  assert.equal(entry.status, 200);
  assert.match(entry.headers.get('content-type'), /javascript/);
  const core = (await entry.text()).match(/from\s*["'](\.\/three\.core\.min\.js)["']/);
  assert.ok(core);
  const dependency = await fetch(new URL(core[1], entry.url));
  assert.equal(dependency.status, 200);
  assert.match(dependency.headers.get('content-type'), /javascript/);
});

test('case studies and discovery endpoints expose public pages only', async () => {
  const projects = await fetch(`${baseUrl}/projects`);
  assert.equal(projects.status, 200);
  assert.match(projects.headers.get('content-type'), /text\/html/);
  const html = await projects.text();
  for (const id of ['billboard-source-ai', 'billboard-source-voicemail-ai', 'john22n-iii']) {
    assert.ok(html.includes(`id="${id}"`));
    assert.ok(html.includes(`https://github.com/john22n/${id}`));
  }
  const robots = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Sitemap: https:\/\/john22n-iii.com\/sitemap.xml/);
  const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type'), /application\/xml/);
  assert.match(await sitemap.text(), /<loc>https:\/\/john22n-iii.com\/projects<\/loc>/);
  for (const privatePath of ['/portfolio.json', '/brag/inbox/', '/.env']) {
    assert.equal((await fetch(`${baseUrl}${privatePath}`)).status, 404);
  }
});

test('admin page requires HTTP Basic authentication', async () => {
  for (const path of ['/admin', '/admin/']) {
    const unauthorized = await fetch(`${baseUrl}${path}`);
    assert.equal(unauthorized.status, 401);
    assert.match(unauthorized.headers.get('www-authenticate'), /^Basic /);
  }

  const authorized = await fetch(`${baseUrl}/admin`, {
    headers: { authorization: basicAdminHeader },
  });
  assert.equal(authorized.status, 200);
  assert.match(authorized.headers.get('set-cookie'), /blog_admin=.*HttpOnly.*SameSite=Strict/);
  const page = await authorized.text();
  assert.match(page, /Publishing <i>desk/);
  assert.match(page, /Age of Experience/);
});

test('admin visitor metrics count unique hashed IPs and repeat visits', async () => {
  const unauthorized = await fetch(`${baseUrl}/api/metrics/visitors`);
  assert.equal(unauthorized.status, 401);

  const before = await fetch(`${baseUrl}/api/metrics/visitors`, {
    headers: { authorization: basicAdminHeader },
  }).then((response) => response.json());

  await fetch(baseUrl, { headers: { 'x-forwarded-for': '198.51.100.10' } });
  await fetch(baseUrl, { headers: { 'x-forwarded-for': '198.51.100.10' } });
  await fetch(baseUrl, { headers: { 'x-forwarded-for': '203.0.113.20' } });

  const response = await fetch(`${baseUrl}/api/metrics/visitors`, {
    headers: { authorization: basicAdminHeader },
  });
  const metrics = await response.json();

  assert.equal(response.status, 200);
  assert.equal(metrics.unique_visitors, before.unique_visitors + 2);
  assert.equal(metrics.total_visits, before.total_visits + 3);
  assert.ok(metrics.unique_today >= 2);
  assert.ok(metrics.unique_last_7_days >= 2);
});

test('admin visitor metrics count unique resume clicks and repeat clicks', async () => {
  const before = await fetch(`${baseUrl}/api/metrics/visitors`, {
    headers: { authorization: basicAdminHeader },
  }).then((response) => response.json());

  const eventUrl = `${baseUrl}/api/events/resume-click`;
  await fetch(eventUrl, { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.10' } });
  await fetch(eventUrl, { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.10' } });
  await fetch(eventUrl, { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.20' } });

  const metrics = await fetch(`${baseUrl}/api/metrics/visitors`, {
    headers: { authorization: basicAdminHeader },
  }).then((response) => response.json());

  assert.equal(metrics.unique_resume_clickers, before.unique_resume_clickers + 2);
  assert.equal(metrics.total_resume_clicks, before.total_resume_clicks + 3);
});

test('game analytics distinguish players, replays and completed matches', async () => {
  const readMetrics = () => fetch(`${baseUrl}/api/metrics/visitors`, {
    headers: { authorization: basicAdminHeader },
  }).then(response => response.json());
  const counts = async () => {
    const metrics = await readMetrics();
    return [metrics.players_today, metrics.players_last_7_days, metrics.unique_players, metrics.matches_started];
  };
  async function play(cookie) {
    const response = await fetch(`${baseUrl}/api/events/game-start`, {
      method: 'POST', headers: cookie ? { cookie } : {},
    });
    assert.equal(response.status, 200);
    const player = response.headers.get('set-cookie');
    assert.match(player, /^game_player=.*Path=\/api\/events\/game-start;.*HttpOnly.*SameSite=Strict/);
    return { cookie: player.split(';')[0], ...await response.json() };
  }
  async function progress(match, activeMs, outcome, status = 204) {
    const response = await fetch(`${baseUrl}/api/events/game-progress`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: match.matchId, activeMs, outcome }),
    });
    assert.equal(response.status, status);
  }

  assert.deepEqual(await counts(), [0, 0, 0, 0]);
  assert.equal((await readMetrics()).completion_percent, null);
  const first = await play();
  const replay = await play(`other=1; ${first.cookie}; another=2`);
  const other = await play();
  assert.deepEqual(await counts(), [2, 2, 2, 3]);
  await new Promise((resolve, reject) => {
    db.run(`UPDATE game_matches SET started_at = DATETIME('now', CASE WHEN match_id = ? THEN '-2 days' ELSE '-8 days' END)`, [other.matchId],
      error => error ? reject(error) : resolve());
  });
  assert.deepEqual(await counts(), [0, 1, 2, 3]);
  const unfinished = await play(first.cookie);
  assert.deepEqual(await counts(), [1, 2, 2, 4]);
  await progress(first, 90000, 'win');
  await progress(first, 120000, 'loss');
  await progress(replay, 60000, 'loss');
  await progress(other, 40000, 'stalemate');
  await progress(unfinished, 10000);
  await progress(unfinished, 5000);
  await progress(unfinished, -1, 'win', 400);
  await progress(unfinished, 20000, 'quit', 400);
  const metrics = await readMetrics();
  assert.equal(metrics.average_play_seconds, 50);
  assert.equal(metrics.wins, 1);
  assert.equal(metrics.losses, 1);
  assert.equal(metrics.completion_percent, 75);
});

test('public post reads return the starter posts', async () => {
  const response = await fetch(`${baseUrl}/api/posts`);
  const posts = await response.json();

  assert.equal(response.status, 200);
  assert.equal(posts.length, 3);
  assert.ok(posts.every((post) => post.id && post.title && post.category && post.content));
});

test('publishing rejects unauthorized and invalid requests', async () => {
  const unauthorized = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'A title', category: 'Testing', content: 'Body' }),
  });
  assert.equal(unauthorized.status, 401);

  const invalid = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-blog-key': 'test-admin-key' },
    body: JSON.stringify({ title: '', category: 'Testing', content: 'Body' }),
  });
  assert.equal(invalid.status, 400);
});

test('an administrator can publish and delete a post', async () => {
  const headers = { 'content-type': 'application/json', 'x-blog-key': 'test-admin-key' };
  const published = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'Test post', category: 'Testing', content: 'Test body' }),
  });
  const post = await published.json();
  assert.equal(published.status, 201);
  assert.equal(post.title, 'Test post');

  const posts = await (await fetch(`${baseUrl}/api/posts`)).json();
  assert.ok(posts.some(({ id }) => id === post.id));

  const deleted = await fetch(`${baseUrl}/api/posts/${post.id}`, {
    method: 'DELETE',
    headers: { 'x-blog-key': 'test-admin-key' },
  });
  assert.equal(deleted.status, 204);

  const postsAfterDelete = await (await fetch(`${baseUrl}/api/posts`)).json();
  assert.ok(!postsAfterDelete.some(({ id }) => id === post.id));
});

test('admin browser session can publish and delete a post', async () => {
  const adminPage = await fetch(`${baseUrl}/admin`, {
    headers: { authorization: basicAdminHeader },
  });
  const sessionCookie = adminPage.headers.get('set-cookie').split(';', 1)[0];
  const invalidSession = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: sessionCookie.replace(/\d+/, '0') },
    body: JSON.stringify({ title: 'Invalid session', category: 'Testing', content: 'Test body' }),
  });
  assert.equal(invalidSession.status, 401);

  const published = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: sessionCookie },
    body: JSON.stringify({ title: 'Admin page post', category: 'Testing', content: 'Test body' }),
  });
  const post = await published.json();
  assert.equal(published.status, 201);

  const deleted = await fetch(`${baseUrl}/api/posts/${post.id}`, {
    method: 'DELETE',
    headers: { cookie: sessionCookie },
  });
  assert.equal(deleted.status, 204);
});

test('an administrator can upload a new résumé version', async () => {
  const unauthorized = await fetch(`${baseUrl}/api/resume`);
  assert.equal(unauthorized.status, 401);

  const adminPage = await fetch(`${baseUrl}/admin`, {
    headers: { authorization: basicAdminHeader },
  });
  const sessionCookie = adminPage.headers.get('set-cookie').split(';', 1)[0];
  const invalid = await fetch(`${baseUrl}/api/resume`, {
    method: 'PUT',
    headers: { 'content-type': 'application/pdf', cookie: sessionCookie },
    body: 'not a PDF',
  });
  assert.equal(invalid.status, 400);

  const pdf = Buffer.from('%PDF-1.7\nA replacement résumé\n%%EOF');
  const uploaded = await fetch(`${baseUrl}/api/resume`, {
    method: 'PUT',
    headers: { 'content-type': 'application/pdf', cookie: sessionCookie },
    body: pdf,
  });
  const details = await uploaded.json();
  assert.equal(uploaded.status, 200);
  assert.equal(details.size, pdf.length);
  assert.ok(Date.parse(details.updated_at));

  const resume = await fetch(`${baseUrl}/assets/john-noriega-resume.pdf`);
  assert.equal(resume.headers.get('cache-control'), 'no-cache');
  assert.deepEqual(Buffer.from(await resume.arrayBuffer()), pdf);
});

test('deleting rejects an invalid post ID', async () => {
  const response = await fetch(`${baseUrl}/api/posts/not-a-number`, {
    method: 'DELETE',
    headers: { 'x-blog-key': 'test-admin-key' },
  });
  assert.equal(response.status, 400);
});
