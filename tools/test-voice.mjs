// Voice lines that break heal on their own: the two ways players used to lose each other's voices until one of
// them restarted the game.
//
//   1. A call lost in the lobby: the other player's connection to the lobby blipped just as the call went out, so
//      it was never answered. The half-made line used to sit there for good, never dialled again.
//   2. A line dead at one end only: the side that doesn't make the calls lost it, while the caller still thought it
//      was fine, so nobody ever called again.
//
// Each is set up for real between two players, then we wait for them to hear each other again (audio actually
// arriving both ways, not just a line marked open).
//
//   node tools/test-voice.mjs
//
// CHANNEL=msedge (or chrome) uses that browser, already installed, instead of Playwright's own Chromium.
// ONLY=dead runs only the checks whose names include that.
//
// Starts its own lobby (PEER, default 9100) and dev server (PORT, default 5191) unless BASE is given (a running
// dev server's address, with PEER its lobby's port).

import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const PEER = Number(process.env.PEER ?? 9100);
const PORT = Number(process.env.PORT ?? 5191);
const BASE = process.env.BASE || `http://localhost:${PORT}`;
const FLAGS = `peer=127.0.0.1:${PEER}&debug&fx=low&fps=10&nodraw`;
const win = process.platform === 'win32';

const procs = [];
const run = (cmd, args) => {
  const p = spawn(cmd, args, { stdio: 'ignore', detached: !win, shell: win });
  procs.push(p);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, ms = 60000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      await fetch(url);
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`Timed out waiting for ${url}`);
}
if (!process.env.BASE) {
  run('npx', ['peerjs', '--port', String(PEER), '--path', '/', '--host', '127.0.0.1']);
  run('npx', ['vite', '--port', String(PORT), '--strictPort']);
  await waitFor(`http://127.0.0.1:${PEER}/`);
  await waitFor(`${BASE}/`);
}

let browser = null;
const errors = [];
async function open(name, path) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 420 }, permissions: ['microphone'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`${BASE}/${path}&${FLAGS}`);
  page.label = name;
  return page;
}
async function until(page, fn, arg, ms, what) {
  try {
    await page.waitForFunction(fn, arg, { timeout: ms, polling: 250 });
  } catch {
    throw new Error(`timed out waiting for ${what} on ${page.label}`);
  }
}
const jsClick = async (page, sel, ms = 120000) => {
  await page.waitForSelector(sel, { state: 'attached', timeout: ms });
  await page.$eval(sel, (el) => el.click());
};

const results = [];
const ONLY = process.env.ONLY;
async function check(name, fn) {
  if (ONLY && !name.includes('begin') && !name.includes(ONLY)) return;
  const t0 = Date.now();
  try {
    await fn();
    results.push(true);
    console.log('PASS', name, `(${Math.round((Date.now() - t0) / 1000)}s)`);
  } catch (e) {
    results.push(false);
    console.log('FAIL', name, `(${Math.round((Date.now() - t0) / 1000)}s)`, '-', e.message);
  }
}

let exitCode = 1;
try {
  browser = await chromium.launch({
    channel: process.env.CHANNEL || undefined,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const st = await open('Storyteller', '?st');
  await until(st, () => window.__host && window.__hostNet?.getState().status === 'open', null, 120000, 'the room to open');
  const room = await st.evaluate(() => window.__host.getState().g.room);

  async function join(name, animal) {
    const p = await open(name, `?room=${room}`);
    await p.waitForSelector('.join-name input', { timeout: 180000 });
    await p.fill('.join-name input', name, { timeout: 180000 });
    await jsClick(p, '.join-name button');
    await jsClick(p, `.join-tile[title="${animal}"]`);
    await jsClick(p, '.join-animal .cosy-btn.primary');
    await jsClick(p, '.join-mic .cosy-btn.big:not(.primary)');
    await p.waitForSelector('.mic-meter', { timeout: 60000 });
    await jsClick(p, '.join-mic .cosy-btn.primary');
    await p.waitForSelector('.place-chip', { timeout: 60000 });
    return p;
  }
  const abbey = await join('Abbey', 'Fox');
  const colter = await join('Colter', 'Shark');
  // Side by side in the square, so they should hear each other.
  for (const [p, x] of [[abbey, 4], [colter, 5]]) await p.evaluate((x) => window.__engine.place('town', x, 24, 0, false), x);

  const idOf = (p) => p.evaluate(() => window.__local.voiceId);
  await until(abbey, () => Boolean(window.__local.voiceId), null, 30000, 'a voice id');
  await until(colter, () => Boolean(window.__local.voiceId), null, 30000, 'a voice id');
  // The lower id makes the calls; the higher one waits for them.
  const ids = { abbey: await idOf(abbey), colter: await idOf(colter) };
  const [caller, callee] = ids.abbey < ids.colter ? [abbey, colter] : [colter, abbey];
  const callerId = ids.abbey < ids.colter ? ids.abbey : ids.colter;
  const calleeId = ids.abbey < ids.colter ? ids.colter : ids.abbey;

  /** Audio packets received so far from `from` on this page's current line to them (null: no open line). */
  const received = (page, from) =>
    page.evaluate(async (from) => {
      const link = window.__voice.links.get(from);
      const pc = link?.open ? link.call.peerConnection : null;
      if (!pc) return null;
      let n = 0;
      (await pc.getStats()).forEach((s) => s.type === 'inbound-rtp' && s.kind === 'audio' && (n += s.packetsReceived));
      return n;
    }, from);
  /** Waits until this page is getting audio from `from` (packets arriving, and its voice playing). */
  async function hears(page, from, ms, what) {
    const end = Date.now() + ms;
    let last = null;
    while (Date.now() < end) {
      const n = await received(page, from);
      const playing = await page.evaluate((from) => {
        const a = window.__voice.links.get(from)?.audio;
        return Boolean(a && a.srcObject && !a.paused && a.volume > 0.5);
      }, from);
      if (n !== null && last !== null && n > last + 5 && playing) return;
      last = n;
      await sleep(1000);
    }
    throw new Error(`${page.label} can't hear ${what}`);
  }

  await check('both hear each other to begin with', async () => {
    await hears(caller, calleeId, 60000, 'the other player');
    await hears(callee, callerId, 60000, 'the other player');
  });

  await check('a call lost in the lobby is dialled again, and they hear each other', async () => {
    // The side that's called stops answering for a few seconds, as if the call never reached it.
    await callee.evaluate(() => {
      const peer = window.__voice.peer;
      window.__answering = peer.listeners('call');
      peer.removeAllListeners('call');
    });
    // Both lose the line; the caller calls again, and nobody answers.
    await caller.evaluate((id) => window.__voice.drop(id, window.__voice.links.get(id)), calleeId);
    await callee.evaluate((id) => window.__voice.links.get(id) && window.__voice.drop(id, window.__voice.links.get(id)), callerId);
    await until(caller, (id) => window.__voice.links.get(id)?.open === false, calleeId, 20000, 'the new call to go out');
    await sleep(3000);
    await callee.evaluate(() => {
      for (const f of window.__answering) window.__voice.peer.on('call', f);
    });
    await hears(caller, calleeId, 45000, 'the other player again');
    await hears(callee, callerId, 45000, 'the other player again');
  });

  await check('a call made while the other player is off the lobby for a few seconds gets through once they are back', async () => {
    // Their connection to the lobby drops (a phone moving between networks) and takes a while to come back, longer
    // than the lobby holds a call for them.
    await callee.evaluate(() => {
      const peer = window.__voice.peer;
      window.__reconnect = peer.reconnect.bind(peer);
      peer.reconnect = () => {};
      peer.disconnect();
    });
    await caller.evaluate((id) => window.__voice.drop(id, window.__voice.links.get(id)), calleeId);
    await callee.evaluate((id) => window.__voice.links.get(id) && window.__voice.drop(id, window.__voice.links.get(id)), callerId);
    await sleep(9000);
    await callee.evaluate(() => {
      const peer = window.__voice.peer;
      peer.reconnect = window.__reconnect;
      peer.reconnect();
    });
    await hears(caller, calleeId, 45000, 'the other player again');
    await hears(callee, callerId, 45000, 'the other player again');
  });

  await check('a line dead at one end only is called again from that end, and they hear each other', async () => {
    // The side that doesn't make calls loses the line without the caller noticing.
    await callee.evaluate((id) => {
      const v = window.__voice;
      const link = v.links.get(id);
      v.links.delete(id);
      link.audio.srcObject = null;
    }, callerId);
    expect((await received(caller, calleeId)) !== null, 'the caller lost its line too');
    await hears(callee, callerId, 45000, 'the other player again');
    await hears(caller, calleeId, 45000, 'the other player again');
  });

  await check('at a town meeting round the table, everyone hears everyone', async () => {
    const steele = await join('Steele', 'Penguin');
    const jarrod = await join('Jarrod', 'Kaiju');
    const all = [abbey, colter, steele, jarrod];
    // Scattered round the town first, so most of them have no line to each other yet.
    const spots = [[-30, 30], [30, -30], [40, 40], [-40, -40]];
    for (const [i, p] of all.entries()) await p.evaluate(([x, z]) => window.__engine.place('town', x, z, 0, false), spots[i]);
    await sleep(2000);
    // The bell: everyone takes their stool, and the whole meeting's calls go out at once.
    await st.evaluate(() => window.__st.st.callTownHall());
    for (const p of all) await jsClick(p, '.bell-call .bell-actions .cosy-btn.primary', 30000);
    for (const p of all) await until(p, () => window.__hud.getState().meetingSeated, null, 30000, 'to be seated at the meeting');
    const vid = [];
    for (const p of all) vid.push(await idOf(p));
    for (const [i, p] of all.entries()) for (const [j] of all.entries()) if (i !== j) await hears(p, vid[j], 45000, `${all[j].label} at the meeting`);
  });

  exitCode = results.every(Boolean) && !errors.length ? 0 : 1;
} catch (e) {
  console.log('FAIL', e.message);
} finally {
  if (errors.length) console.log('\nPage errors:\n' + [...new Set(errors)].slice(0, 20).join('\n'));
  console.log(`\n${results.filter(Boolean).length} passed, ${results.filter((r) => !r).length} failed`);
  await browser?.close();
  for (const p of procs) {
    try {
      if (win) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(-p.pid);
    } catch {
      p.kill();
    }
  }
  process.exit(exitCode);
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
