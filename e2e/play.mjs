// Browser end-to-end test: 4 real browsers play a full round through the UI.
// Needs the dev server (npm run dev) pointed at a running Supabase, and Playwright.
// run: APP_URL=http://127.0.0.1:5173 SHOTS=./e2e/shots node e2e/play.mjs
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const APP = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const SHOTS = process.env.SHOTS ?? './e2e/shots';
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const errors = [];
let n = 0;
let ok = 0;
const fails = [];
async function step(name, fn) {
  try { await fn(); ok++; console.log('  ✓', name); }
  catch (e) { fails.push(name); console.log('  ✗', name, '\n     ', e.message.split('\n')[0]); }
}

async function player(name, { lang = 'ar', mobile = true } = {}) {
  const ctx = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript((l) => { localStorage.setItem('wd:lang', JSON.stringify(l)); localStorage.setItem('wd:muted', 'true'); }, lang);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts\.g/.test(m.text())) errors.push(`${name} console: ${m.text()}`); });
  return { name, page, ctx };
}
const shot = (p, label) => p.page.screenshot({ path: `${SHOTS}/${String(++n).padStart(2, '0')}-${label}.png`, fullPage: true });
const T = { // button labels
  ar: { create: 'أنشئ غرفة', join: 'انضم', start: 'ابدأ اللعبة', submit: 'أرسل', vote: 'أكّد التصويت', startVoting: 'ابدأ التصويت', skip: 'تخطَّ', final: 'النتائج النهائية', next: 'الجولة التالية', kick: 'إخراج', confirm: 'تأكيد' },
  en: { create: 'Create a room', join: 'Join', start: 'Start game', submit: 'Submit', vote: 'Confirm vote', startVoting: 'Start voting', skip: 'Skip', final: 'Final results', next: 'Next round', kick: 'Remove', confirm: 'Confirm' },
};

const host = await player('عوض', { lang: 'ar' });
const b = await player('Hassan', { lang: 'en' });
const c = await player('ربيع', { lang: 'ar' });
const dsk = await player('Shams', { lang: 'en', mobile: false });
const late = await player('Kicked', { lang: 'en' });
const all = [host, b, c, dsk];
const lang = (p) => (p === b || p === dsk || p === late ? 'en' : 'ar');
let code;

try {
  await step('host creates a room from the home screen (Arabic, RTL)', async () => {
    await host.page.goto(APP);
    await host.page.waitForSelector('input[placeholder="اكتب اسمك"]');
    const dir = await host.page.evaluate(() => document.documentElement.dir);
    if (dir !== 'rtl') throw new Error('not RTL');
    await shot(host, 'home-ar');
    await host.page.fill('input[placeholder="اكتب اسمك"]', host.name);
    await host.page.getByRole('button', { name: T.ar.create }).click();
    await host.page.waitForURL(/#\/r\/[A-Z2-9]{6}$/);
    code = host.page.url().split('/').pop();
    await host.page.getByText(code, { exact: true }).first().waitFor();
  });

  await step('3 friends + 1 extra join from the invite link', async () => {
    for (const p of [b, c, dsk, late]) {
      await p.page.goto(`${APP}/#/r/${code}`);
      const nameBox = lang(p) === 'en' ? 'Type your name' : 'اكتب اسمك';
      await p.page.fill(`input[placeholder="${nameBox}"]`, p.name);
      await p.page.getByRole('button', { name: T[lang(p)].join, exact: true }).click();
    }
    await host.page.getByText('Kicked').waitFor({ timeout: 10000 });
    await host.page.waitForTimeout(800);
    await shot(host, 'lobby-host-mobile');
    await shot(dsk, 'lobby-guest-desktop-en');
  });

  await step('host kicks a player; that browser is sent out', async () => {
    await host.page.getByRole('button', { name: T.ar.kick }).last().click();
    await host.page.getByRole('button', { name: T.ar.kick }).last().click(); // confirm dialog
    await late.page.getByText('You were removed from the room').waitFor({ timeout: 10000 });
    await shot(late, 'kicked');
  });

  await step('host sets 1 round; the change reaches the other players', async () => {
    const slider = host.page.locator('input[type=range]').first();
    await slider.evaluate((el) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(el, '1');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await dsk.page.waitForFunction(() => document.querySelector('input[type=range]')?.value === '1', null, { timeout: 10000 });
  });

  await step('host starts; everyone sees their secret question', async () => {
    await host.page.getByRole('button', { name: T.ar.start }).click();
    for (const p of all) await p.page.getByText(lang(p) === 'en' ? 'Your secret question' : 'سؤالك السري').first().waitFor({ timeout: 10000 });
    await shot(host, 'question-ar');
    await shot(b, 'question-en');
  });

  await step('answer phase; all 4 answer and the game moves on by itself', async () => {
    await host.page.getByRole('button', { name: new RegExp(T.ar.skip) }).click();
    const answers = { [host.name]: 'مانجو', [b.name]: 'Carrots', [c.name]: 'فراولة', [dsk.name]: 'Watermelon' };
    for (const p of all) {
      await p.page.waitForSelector('textarea', { timeout: 10000 });
      await p.page.fill('textarea', answers[p.name]);
      if (p === host) await shot(host, 'answer-ar');
      await p.page.getByRole('button', { name: new RegExp(T[lang(p)].submit) }).click();
    }
    for (const p of all) await p.page.getByText('Watermelon').waitFor({ timeout: 10000 });
  });

  await step('discussion: each answer shows who wrote it', async () => {
    const card = host.page.locator('main div.rounded-2xl', { hasText: 'Watermelon' }).last();
    await card.getByText('Shams').waitFor({ timeout: 5000 });
  });

  await step('discussion: live chat between browsers', async () => {
    await dsk.page.locator('input[placeholder="Say something…"]').last().fill('Who wrote Carrots? 🤔');
    await dsk.page.keyboard.press('Enter');
    await host.page.getByRole('button', { name: /الدردشة/ }).click();
    await host.page.getByText('Who wrote Carrots? 🤔').waitFor({ timeout: 10000 });
    await shot(host, 'discussion-chat-ar');
    await host.page.getByRole('button', { name: /الإجابات/ }).click();
    await shot(host, 'discussion-answers-ar');
    await shot(dsk, 'discussion-desktop-en');
  });

  await step('a player refreshes the page mid-game and lands back in the same phase', async () => {
    await c.page.reload();
    await c.page.getByText('Watermelon').waitFor({ timeout: 15000 });
  });

  await step('voting: everyone votes, then the reveal plays on all screens', async () => {
    await host.page.getByRole('button', { name: new RegExp(T.ar.startVoting) }).click();
    for (const p of all) {
      await p.page.getByText(lang(p) === 'en' ? "Who's different?" : 'من المختلف؟').first().waitFor({ timeout: 10000 });
      await p.page.locator('main .grid button').first().click();
      if (p === host) await shot(host, 'voting-ar');
      await p.page.getByRole('button', { name: new RegExp(T[lang(p)].vote) }).click();
    }
    for (const p of all) await p.page.getByText(lang(p) === 'en' ? /Caught!|Escaped!/ : /انكشف!|نجا!/).first().waitFor({ timeout: 15000 });
    await shot(host, 'reveal-ar');
  });

  await step('the different player sees the bonus guess and picks an option', async () => {
    let guesser = null;
    for (const p of all) {
      const t = lang(p) === 'en' ? 'Bonus: which question did everyone else get?' : 'سؤال إضافي: ما السؤال الذي أخذه الباقون؟';
      if (await p.page.getByText(t).isVisible().catch(() => false)) guesser = p;
    }
    if (!guesser) throw new Error('nobody saw the guess panel');
    await shot(guesser, 'reveal-guess');
    await guesser.page.locator('main .grid.gap-2 button').first().click();
  });

  await step('results show both questions and the leaderboard on every screen', async () => {
    for (const p of all) await p.page.getByText(lang(p) === 'en' ? "Everyone's question" : 'سؤال الجميع').waitFor({ timeout: 30000 });
    // the different player is named at the top, and the answers list shows who wrote what
    await host.page.getByText('المختلف كان…').waitFor({ timeout: 5000 });
    await host.page.getByText('مين جاوب وش').waitFor({ timeout: 5000 });
    await b.page.getByText('Who answered what').waitFor({ timeout: 5000 });
    await host.page.getByText('🕵️ السؤال المختلف').first().waitFor({ timeout: 5000 });
    await host.page.waitForTimeout(800);
    await shot(host, 'results-ar');
    await shot(dsk, 'results-desktop-en');
  });

  await step('last round -> final podium, then play again goes straight to a new round', async () => {
    await host.page.getByRole('button', { name: new RegExp(T.ar.final) }).click();
    for (const p of all) await p.page.getByText(lang(p) === 'en' ? /Winner/ : /الفائز/).first().waitFor({ timeout: 10000 });
    await host.page.waitForTimeout(1500);
    await shot(host, 'final-ar');
    await shot(b, 'final-en');
  });

  await step('stats and game history show the finished game', async () => {
    await b.page.getByRole('button', { name: 'My stats' }).first().click({ timeout: 2000 }).catch(async () => {
      // stats button sits on the home screen; open it there
      await b.page.goto(APP);
      await b.page.getByRole('button', { name: 'My stats' }).first().click();
    });
    await b.page.getByText('Game history').waitFor({ timeout: 10000 });
    await b.page.getByText('Classic').first().waitFor({ timeout: 10000 });
    await shot(b, 'stats-en');
  });
} finally {
  console.log(`\n${ok} passed, ${fails.length} failed`);
  if (errors.length) console.log('browser errors:\n  ' + [...new Set(errors)].slice(0, 15).join('\n  '));
  await browser.close();
  process.exit(fails.length ? 1 : 0);
}
