import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pages = [
  'index.html',
  'sel-insights.html',
  'sel-insights-02-facing-setbacks.html',
  'sel-insights-03-joining-the-group.html',
  'sel-insights-04-learning-moments.html',
  'sel-insights-05-repairing-relationships.html',
  'sel-video-01-separation-and-love.html',
  'sel-video-02-okay-to-be-angry.html',
  'sel-video-03-afraid-of-the-dark.html',
  'sel-video-04-facing-failure.html',
  'sel-video-05-slow-sadness.html',
  'sel-video-06-tears-and-expression.html',
  'sel-video-07-nervous-on-stage.html',
  'sel-video-08-comparison-and-jealousy.html',
  'sel-video-09-worry-and-anxiety.html',
  'sel-video-10-making-friends.html',
  'sel-video-11-conflict-and-speaking-up.html',
  'sel-books.html',
  'sel-book-01-mixed-colors.html',
  'sel-book-02-piglet-dont-cry.html',
  'sel-book-03-really-want-to-win.html',
  'sel-book-04-elephant-afraid-of-dark.html',
  'sel-book-05-wont-let-go.html',
  'sel-book-06-beautiful-rainy-day.html',
  'sel-book-07-samishi-worries.html',
  'sel-book-08-bob-the-artist.html',
  'sel-book-09-lost-beloved-thing.html',
  'sel-book-10-little-wir.html',
];
const viewports = [
  { name: '1280', width: 1280, height: 800 },
  { name: '390', width: 390, height: 844 },
];

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
};

function startServer(serveRoot = root) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    const rel = url === '/' ? '/index.html' : url;
    const file = path.normalize(path.join(serveRoot, rel));
    if (!file.startsWith(serveRoot)) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function shotIndex(browser, port, vp) {
  const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  await page.addInitScript(() => {
    let seed = 20261230;
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 30000 });
  // Homepage CSS uses smooth scrolling and scroll anchoring. Disable both for the capture only.
  await page.addStyleTag({ content: 'html,body,*{scroll-behavior:auto!important;overflow-anchor:none!important}' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.querySelectorAll('img[loading="lazy"]').forEach((img) => { img.loading = 'eager'; });
    for (const img of document.images) {
      if (!img.getAttribute('src')) continue;
      if (!img.complete) {
        await new Promise((resolve) => {
          img.addEventListener('load', resolve, { once: true });
          img.addEventListener('error', resolve, { once: true });
          setTimeout(resolve, 4000);
        });
      }
      try { await img.decode(); } catch {}
    }
    const track = document.getElementById('momentTrack');
    if (track) track.scrollLeft = 0;
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
  });
  await page.waitForFunction(() => window.scrollY === 0);
  await page.evaluate(() => {
    const track = document.getElementById('momentTrack');
    if (track) track.scrollLeft = 0;
    window.scrollTo(0, 0);
  });
  const pending = await page.evaluate(() => [...document.images]
    .filter((img) => img.getAttribute('src') && !img.complete)
    .map((img) => img.getAttribute('src')));
  if (pending.length) throw new Error(`index images still loading: ${pending.slice(0, 4).join(', ')}`);
  const buffer = await page.screenshot({ fullPage: true });
  await page.close();
  return PNG.sync.read(buffer);
}

async function compareIndexWithMain(browser) {
  const baselineRoot = fs.mkdtempSync(path.join('/tmp', 'sel-main-'));
  try {
    execFileSync('git', ['fetch', 'origin', 'main'], { cwd: root, stdio: 'ignore' });
  } catch {
    // Local runs may already have origin/main.
  }
  execFileSync('bash', ['-lc', `git archive origin/main | tar -x -C "${baselineRoot}"`], { cwd: root });
  const mainServer = await startServer(baselineRoot);
  const headServer = await startServer(root);
  try {
    for (const vp of viewports) {
      const before = await shotIndex(browser, mainServer.address().port, vp);
      const after = await shotIndex(browser, headServer.address().port, vp);
      if (before.width !== after.width || before.height !== after.height) {
        fail(`index ${vp.name}: size ${before.width}x${before.height} vs ${after.width}x${after.height}`);
        continue;
      }
      const diff = new PNG({ width: before.width, height: before.height });
      const mismatched = pixelmatch(before.data, after.data, diff.data, before.width, before.height, { threshold: 0.1 });
      const pct = (mismatched / (before.width * before.height)) * 100;
      console.log(`index ${vp.name}: ${mismatched} px (${pct.toFixed(4)}%)`);
      if (pct > 0.01) fail(`index ${vp.name}: pixel diff ${mismatched} (${pct.toFixed(4)}%)`);
    }
  } finally {
    mainServer.close();
    headServer.close();
    fs.rmSync(baselineRoot, { recursive: true, force: true });
  }
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

const server = await startServer();
const { port } = server.address();
const browser = await chromium.launch({ args: ['--no-sandbox'] });
let checks = 0;

try {
  for (const file of pages) {
    for (const vp of viewports) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      const errors = [];
      page.on('pageerror', (err) => errors.push(String(err)));
      page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
      const response = await page.goto(`http://127.0.0.1:${port}/${file}`, { waitUntil: 'load', timeout: 30000 });
      if (!response || response.status() !== 200) fail(`${file} ${vp.name}: status ${response && response.status()}`);
      if (errors.length) fail(`${file} ${vp.name}: console ${errors.join(' | ')}`);

      if (file.startsWith('sel-book-')) {
        const cover = await page.evaluate(async () => {
          const img = document.querySelector('.insight-panel.video-hero > img.book-cover');
          if (!img) return 'missing cover';
          if (!img.complete) {
            await new Promise((resolve) => {
              img.addEventListener('load', resolve, { once: true });
              img.addEventListener('error', resolve, { once: true });
              setTimeout(resolve, 4000);
            });
          }
          if (!img.complete || img.naturalWidth < 1) return 'cover did not load';
          return '';
        });
        if (cover) fail(`${file} ${vp.name}: ${cover}`);
      }

      if (file !== 'index.html') {
        const result = await page.evaluate(() => {
          const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
          const probe = document.createElement('div');
          document.body.appendChild(probe);
          const resolve = (value) => {
            probe.style.color = value;
            const out = getComputedStyle(probe).color;
            return out;
          };
          const h1 = document.querySelector('main h1');
          const h2 = document.querySelector('main h2');
          const h3 = document.querySelector('main h3');
          const kicker = document.querySelector('.insight-kicker');
          const card = document.querySelector('.life-story-page .card, .video-guide-page .card, .insights-page .card');
          const body = getComputedStyle(document.body);
          const issues = [];
          const ls = (el, em, label) => {
            const cs = getComputedStyle(el);
            const expected = parseFloat(cs.fontSize) * em;
            const actual = cs.letterSpacing === 'normal' ? 0 : parseFloat(cs.letterSpacing);
            if (Math.abs(actual - expected) > 0.05) issues.push(`${label}: ${cs.letterSpacing} != ${expected}px`);
          };
          if (h1) ls(h1, 0.025, 'h1 letter-spacing');
          if (h2) ls(h2, 0.025, 'h2 letter-spacing');
          if (h3) {
            ls(h3, 0.02, 'h3 letter-spacing');
            if (getComputedStyle(h3).fontWeight !== '900') issues.push(`h3 weight ${getComputedStyle(h3).fontWeight}`);
          }
          if (kicker) {
            const cs = getComputedStyle(kicker);
            if (cs.fontSize !== '13px') issues.push(`kicker size ${cs.fontSize}`);
            if (cs.borderRadius !== '99px') issues.push(`kicker radius ${cs.borderRadius}`);
            if (cs.paddingTop !== '5px' || cs.paddingLeft !== '15px') issues.push(`kicker padding ${cs.padding}`);
            if (cs.backgroundColor !== 'rgb(255, 254, 251)') issues.push(`kicker bg ${cs.backgroundColor}`);
            if (cs.color !== 'rgb(82, 111, 77)') issues.push(`kicker color ${cs.color}`);
          }
          const volCard = document.querySelector('.life-story-page .moment, .life-story-page #games .card');
          if (volCard) {
            const cs = getComputedStyle(volCard);
            if (cs.backgroundColor !== 'rgb(255, 254, 251)') issues.push(`card bg ${cs.backgroundColor}`);
            if (cs.borderTopColor !== 'rgb(233, 217, 198)') issues.push(`card border ${cs.borderTopColor}`);
            if (cs.boxShadow !== 'none') issues.push(`card shadow ${cs.boxShadow}`);
          }
          const epCard = document.querySelector('.video-guide-page .card');
          if (epCard) {
            const cs = getComputedStyle(epCard);
            if (cs.backgroundColor !== 'rgb(255, 254, 251)') issues.push(`card bg ${cs.backgroundColor}`);
            if (cs.borderTopColor !== 'rgb(233, 217, 198)') issues.push(`card border ${cs.borderTopColor}`);
            if (cs.boxShadow !== 'none') issues.push(`card shadow ${cs.boxShadow}`);
          }
          const bookCard = document.querySelector('.book-shelf-page .card, .book-guide-page .card');
          if (bookCard) {
            const cs = getComputedStyle(bookCard);
            if (cs.backgroundColor !== 'rgb(255, 254, 251)') issues.push(`card bg ${cs.backgroundColor}`);
            if (cs.borderTopColor !== 'rgb(233, 217, 198)') issues.push(`card border ${cs.borderTopColor}`);
            if (cs.boxShadow !== 'none') issues.push(`card shadow ${cs.boxShadow}`);
          }
          const expectedSize = window.innerWidth <= 480 ? '15.5px' : '16px';
          if (body.fontSize !== expectedSize) issues.push(`body size ${body.fontSize}`);
          const lh = parseFloat(body.lineHeight) / parseFloat(body.fontSize);
          if (Math.abs(lh - 1.85) > 0.02) issues.push(`body line-height ${body.lineHeight}`);
          if (window.innerWidth >= 1024) {
            const blocks = [...document.querySelectorAll('main .intro, main .section > h2, main .section > h3, main .section > p, main .section > ul, main .section > ol, main .quote, main .note')];
            for (const el of blocks) {
              if (el.closest('.card, .insight-panel, .grid, .endnote .card')) continue;
              const parent = el.parentElement;
              const pr = parent.getBoundingClientRect();
              const pcs = getComputedStyle(parent);
              const leftEdge = pr.left + parseFloat(pcs.paddingLeft);
              const rightEdge = pr.right - parseFloat(pcs.paddingRight);
              const r = el.getBoundingClientRect();
              const left = r.left - leftEdge;
              const right = rightEdge - r.right;
              if (Math.abs(left - right) > 1.5) {
                issues.push(`${el.tagName.toLowerCase()} inset ${left.toFixed(1)} / ${right.toFixed(1)}`);
              }
              const align = parent.querySelector(':scope > .grid, :scope > .card, :scope > .quote, :scope > .note');
              if (align && align !== el) {
                const ar = align.getBoundingClientRect();
                if (Math.abs(ar.right - r.right) > 1.5) {
                  issues.push(`${el.tagName.toLowerCase()} right ${r.right.toFixed(1)} != ${ar.right.toFixed(1)}`);
                }
              }
            }
          }
          probe.remove();
          return { issues, tokens: { card: token('--card'), border: token('--card-border') } };
        });
        if (result.tokens.card.toLowerCase() !== '#fff8ec') fail(`${file}: --card ${result.tokens.card}`);
        if (result.tokens.border.toLowerCase() !== '#e9d9c6') fail(`${file}: --card-border ${result.tokens.border}`);
        for (const issue of result.issues) fail(`${file} ${vp.name}: ${issue}`);
      }
      checks += 1;
      await page.close();
    }
  }

  for (const file of pages.filter((name) => name !== 'index.html')) {
    const page = await browser.newPage({ viewport: { width: 1024, height: 800 } });
    const response = await page.goto(`http://127.0.0.1:${port}/${file}`, { waitUntil: 'load', timeout: 30000 });
    if (!response || response.status() !== 200) fail(`${file} 1024: status ${response && response.status()}`);
    const issues = await page.evaluate(() => {
      const issues = [];
      const blocks = [...document.querySelectorAll('main .intro, main .section > h2, main .section > h3, main .section > p, main .section > ul, main .section > ol, main .quote, main .note')];
      for (const el of blocks) {
        if (el.closest('.card, .insight-panel, .grid')) continue;
        const parent = el.parentElement;
        const pr = parent.getBoundingClientRect();
        const pcs = getComputedStyle(parent);
        const leftEdge = pr.left + parseFloat(pcs.paddingLeft);
        const rightEdge = pr.right - parseFloat(pcs.paddingRight);
        const r = el.getBoundingClientRect();
        const left = r.left - leftEdge;
        const right = rightEdge - r.right;
        if (Math.abs(left - right) > 1.5) issues.push(`${el.tagName.toLowerCase()} inset ${left.toFixed(1)} / ${right.toFixed(1)}`);
        const align = parent.querySelector(':scope > .grid, :scope > .card, :scope > .quote, :scope > .note');
        if (align && align !== el && Math.abs(align.getBoundingClientRect().right - r.right) > 1.5) {
          issues.push(`${el.tagName.toLowerCase()} right edge mismatch`);
        }
      }
      return issues;
    });
    for (const issue of issues) fail(`${file} 1024: ${issue}`);
    checks += 1;
    await page.close();
  }

  for (const vp of [{ name: '1440', width: 1440, height: 900 }, { name: '1280', width: 1280, height: 800 }, { name: '1024', width: 1024, height: 800 }, { name: '390', width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`http://127.0.0.1:${port}/sel-insights.html`, { waitUntil: 'load', timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#ch1 .casel-figure-marked').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => {
      const imgs = [...document.querySelectorAll('#ch1 .casel-sticker img')];
      if (imgs.length !== 3) return false;
      if (window.innerWidth <= 600) {
        return imgs.every((img) => getComputedStyle(img.closest('.casel-sticker')).display === 'none');
      }
      return imgs.every((img) => img.complete && img.naturalWidth > 8);
    });
    const issues = await page.evaluate(() => {
      const issues = [];
      const wheels = [...document.querySelectorAll('svg.casel-wheel')];
      if (wheels.length !== 1) issues.push(`wheel count ${wheels.length}`);
      for (const svg of wheels) {
        const texts = [...svg.querySelectorAll('text')].filter((el) => getComputedStyle(el).display !== 'none' && el.textContent.trim());
        const boxes = texts.map((el) => ({ el, text: el.textContent.trim(), box: el.getBBox() }));
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i].box;
            const b = boxes[j].box;
            if (a.x < b.x + b.width - 0.5 && a.x + a.width > b.x + 0.5 && a.y < b.y + b.height - 0.5 && a.y + a.height > b.y + 0.5) {
              issues.push(`${boxes[i].text} overlaps ${boxes[j].text}`);
            }
          }
        }
        const cx = Number(svg.dataset.cx);
        const cy = Number(svg.dataset.cy);
        for (const item of boxes) {
          if (item.el.classList.contains('casel-legend-label') || item.el.classList.contains('casel-center-label')) continue;
          if (item.box.y + item.box.height > cy - 2) {
            issues.push(`${item.text} crosses the horizon`);
          }
        }
        const sun = svg.querySelector('.casel-sun').getBBox();
        const smile = svg.querySelector('.casel-smile').getBBox();
        const center = svg.querySelector('.casel-center-label').getBBox();
        const overlaps = (a, b) => a.x < b.x + b.width - 0.5 && a.x + a.width > b.x + 0.5 && a.y < b.y + b.height - 0.5 && a.y + a.height > b.y + 0.5;
        if (overlaps(center, smile)) issues.push('社會情緒學習 overlaps the smile');
        if (overlaps(center, sun)) issues.push('社會情緒學習 overlaps the sun');
        for (const eye of svg.querySelectorAll('.casel-face')) {
          if (overlaps(center, eye.getBBox())) issues.push('社會情緒學習 overlaps an eye');
        }
        const petals = [...svg.querySelectorAll('.casel-petal')];
        for (const item of boxes) {
          if (!item.el.classList.contains('casel-wedge-label')) continue;
          const petal = petals.find((el) => Math.abs(Number(el.dataset.cx) - Number(item.el.getAttribute('x'))) < 1.5);
          if (!petal) {
            issues.push(`${item.text} has no petal`);
            continue;
          }
          const pcx = Number(petal.dataset.cx);
          const pcy = Number(petal.dataset.cy);
          const rx = Number(petal.dataset.rx) - 4;
          const ry = Number(petal.dataset.ry) - 4;
          const rot = Number(petal.dataset.rot) * Math.PI / 180;
          const corners = [
            [item.box.x, item.box.y],
            [item.box.x + item.box.width, item.box.y],
            [item.box.x, item.box.y + item.box.height],
            [item.box.x + item.box.width, item.box.y + item.box.height],
          ];
          for (const [x, y] of corners) {
            const dx = x - pcx;
            const dy = y - pcy;
            const lx = dx * Math.cos(-rot) - dy * Math.sin(-rot);
            const ly = dx * Math.sin(-rot) + dy * Math.cos(-rot);
            if ((lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) > 1) {
              issues.push(`${item.text} leaves its petal`);
            }
          }
        }
        const stroke = Number.parseFloat(getComputedStyle(svg.querySelector('.casel-arc')).strokeWidth);
        for (const cap of svg.querySelectorAll('rect.casel-capsule[data-arc]')) {
          const arc = svg.querySelector(`.casel-arc[data-arc="${cap.dataset.arc}"]`);
          const r = Number(arc.dataset.r);
          const mx = Number(cap.getAttribute('x')) + Number(cap.getAttribute('width')) / 2;
          const my = Number(cap.getAttribute('y')) + Number(cap.getAttribute('height')) / 2;
          if (Math.abs(mx - cx) > 1 || Math.abs(my - (cy - r)) > 1) {
            issues.push(`${cap.dataset.arc} capsule is not centered on its arc`);
          }
        }
        for (const badge of svg.querySelectorAll('.casel-badge[data-arc="家庭與照顧者"], .casel-badge[data-arc="社區"]')) {
          const arc = svg.querySelector(`.casel-arc[data-arc="${badge.dataset.arc}"]`);
          const r = Number(arc.dataset.r);
          const dist = Math.hypot(Number(badge.dataset.cx) - cx, Number(badge.dataset.cy) - cy);
          if (Math.abs(dist - r) > stroke / 2) {
            issues.push(`badge ${badge.dataset.arc} is outside its arc stroke`);
          }
        }
        const selfPetal = svg.querySelector('.casel-petal.casel-fill-peach');
        const third = svg.querySelector('.casel-badge[data-arc="自我覺察"]');
        if (selfPetal && third) {
          const dx = (Number(third.dataset.cx) - Number(selfPetal.dataset.cx)) / Number(selfPetal.dataset.rx);
          const dy = (Number(third.dataset.cy) - Number(selfPetal.dataset.cy)) / Number(selfPetal.dataset.ry);
          const norm = Math.hypot(dx, dy);
          const edgeGap = Math.abs(norm - 1) * Math.min(Number(selfPetal.dataset.rx), Number(selfPetal.dataset.ry));
          if (norm > 1 && edgeGap > 4) issues.push('badge 3 is more than 4px from the self-awareness petal');
        }
        if (window.innerWidth <= 390) {
          for (const dot of svg.querySelectorAll('.casel-badge .casel-badge-dot')) {
            const rendered = dot.getBoundingClientRect().width;
            if (rendered < 22) issues.push(`badge renders at ${rendered.toFixed(1)}px`);
          }
        } else if (window.innerWidth >= 1280) {
          for (const dot of svg.querySelectorAll('.casel-badge .casel-badge-dot')) {
            const rendered = dot.getBoundingClientRect().width;
            if (rendered < 24 || rendered > 26) issues.push(`badge renders at ${rendered.toFixed(1)}px`);
          }
        }
        const vb = svg.viewBox.baseVal;
        const drawn = svg.getBBox();
        if (drawn.x < vb.x + 8 || drawn.y < vb.y + 8 || drawn.x + drawn.width > vb.x + vb.width - 8 || drawn.y + drawn.height > vb.y + vb.height - 8) {
          issues.push('wheel is clipped by its viewBox');
        }
        if (window.innerWidth <= 390) {
          const svgBox = svg.getBoundingClientRect();
          for (const el of texts) {
            if (!el.classList.contains('casel-wedge-label') && !el.classList.contains('casel-ring-label')) continue;
            const rendered = parseFloat(getComputedStyle(el).fontSize) * svgBox.width / vb.width;
            if (rendered < 11) issues.push(`${el.textContent.trim()} renders at ${rendered.toFixed(1)}px`);
          }
        }
      }
      const figures = [...document.querySelectorAll('.casel-figure')];
      if (figures.length !== 1) issues.push(`architecture figure count ${figures.length}`);
      if (document.querySelector('#ch2 .casel-figure')) issues.push('chapter 2 should not include a casel figure');
      const marked = document.querySelector('#ch1 .casel-figure-marked');
      if (!marked) issues.push('chapter 1 marked figure is missing');
      if (marked) {
        const clouds = [...marked.querySelectorAll('.casel-cloud')];
        if (clouds.length !== 2) issues.push(`ch1 cloud count ${clouds.length}`);
        for (const cloud of clouds) {
          const box = cloud.getBoundingClientRect();
          if (box.width < 8 || box.height < 8) issues.push('ch1 cloud did not render');
          const anim = getComputedStyle(cloud).animationName;
          if (anim !== 'none') issues.push('ch1 cloud animation should pause during checks');
        }
        const left = marked.querySelector('.casel-cloud-left')?.getBoundingClientRect();
        const right = marked.querySelector('.casel-cloud-right')?.getBoundingClientRect();
        if (left && right && right.width < left.width * 1.25) issues.push('right cloud should be clearly larger');
      }
      if (marked) {
        const stickers = [...marked.querySelectorAll('.casel-sticker img')];
        if (stickers.length !== 3) issues.push(`sticker count ${stickers.length}`);
        const figBox = marked.getBoundingClientRect();
        if (window.innerWidth >= 1280 && figBox.height > 520) issues.push(`marked figure height ${figBox.height.toFixed(1)}`);
        if (window.innerWidth <= 600) {
          const wheel = marked.querySelector('.casel-wheel').getBoundingClientRect();
          if (figBox.height > wheel.height + 2) issues.push(`narrow figure extra space ${(figBox.height - wheel.height).toFixed(1)}`);
          for (const pic of marked.querySelectorAll('.casel-sticker')) {
            const box = pic.getBoundingClientRect();
            if (getComputedStyle(pic).display !== 'none' || box.width > 0 || box.height > 0) {
              issues.push('sticker should be hidden on narrow screens');
            }
          }
        } else {
          for (const img of stickers) {
            const box = img.getBoundingClientRect();
            if (box.width < 8 || box.height < 8) issues.push(`${img.alt} did not render`);
          }
        }
      }
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) {
        issues.push('horizontal overflow');
      }
      return issues;
    });
    for (const issue of issues) fail(`sel-insights.html ${vp.name}: ${issue}`);
    if (vp.width > 600) {
      const fig = page.locator('#ch1 .casel-figure-marked');
      const rects = await page.evaluate(() => {
        const figBox = document.querySelector('#ch1 .casel-figure-marked').getBoundingClientRect();
        return [...document.querySelectorAll('#ch1 .casel-figure-marked text, #ch1 .casel-figure-marked .casel-badge, #ch1 .casel-figure-marked .casel-petal, #ch1 .casel-figure-marked .casel-sun')].map((el) => {
          const box = el.getBoundingClientRect();
          return {
            name: (el.textContent || el.getAttribute('class') || '').trim().slice(0, 16),
            left: box.left - figBox.left,
            top: box.top - figBox.top,
            right: box.right - figBox.left,
            bottom: box.bottom - figBox.top,
          };
        });
      });
      const poses = [
        'none',
        'translateY(0) rotate(-2deg)',
        'translateY(-6px) rotate(0.5deg)',
        'translateY(-12px) rotate(3deg)',
      ];
      const frames = [];
      for (const pose of poses) {
        await page.evaluate((transform) => {
          document.querySelectorAll('#ch1 .casel-sticker img').forEach((img) => {
            img.style.animation = 'none';
            img.style.transform = transform;
          });
          document.querySelectorAll('#ch1 .casel-cloud').forEach((cloud) => {
            cloud.style.animation = 'none';
            cloud.style.transform = 'none';
          });
        }, pose);
        frames.push(PNG.sync.read(await fig.screenshot()));
      }
      await page.evaluate(() => {
        document.querySelectorAll('#ch1 .casel-sticker').forEach((el) => { el.style.visibility = 'hidden'; });
      });
      const hidden = PNG.sync.read(await fig.screenshot());
      for (const rect of rects) {
        let covered = 0;
        const x0 = Math.max(0, Math.floor(rect.left));
        const y0 = Math.max(0, Math.floor(rect.top));
        const x1 = Math.min(hidden.width - 1, Math.ceil(rect.right));
        const y1 = Math.min(hidden.height - 1, Math.ceil(rect.bottom));
        for (const shown of frames) {
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const i = (shown.width * y + x) << 2;
              const dr = Math.abs(shown.data[i] - hidden.data[i]);
              const dg = Math.abs(shown.data[i + 1] - hidden.data[i + 1]);
              const db = Math.abs(shown.data[i + 2] - hidden.data[i + 2]);
              if (dr > 28 || dg > 28 || db > 28) covered += 1;
            }
          }
        }
        if (covered > 4) fail(`sel-insights.html ${vp.name}: sticker covers ${rect.name}`);
      }
    }
    {
      const sel = '#ch1 .casel-figure-marked';
      const fig = page.locator(sel);
      await fig.scrollIntoViewIfNeeded();
      const rects = await page.evaluate((figureSel) => {
        const figBox = document.querySelector(figureSel).getBoundingClientRect();
        return [...document.querySelectorAll(`${figureSel} text, ${figureSel} .casel-badge, ${figureSel} .casel-capsule`)].map((el) => {
          const box = el.getBoundingClientRect();
          return {
            name: (el.textContent || el.getAttribute('class') || '').trim().slice(0, 16),
            left: box.left - figBox.left,
            top: box.top - figBox.top,
            right: box.right - figBox.left,
            bottom: box.bottom - figBox.top,
          };
        });
      }, sel);
      const poses = ['none', 'translate(5px,-2px)', 'translate(-5px,2px)'];
      const frames = [];
      for (const pose of poses) {
        await page.evaluate(({ figureSel, transform }) => {
          document.querySelectorAll(`${figureSel} .casel-cloud`).forEach((cloud) => {
            cloud.style.animation = 'none';
            cloud.style.transform = transform;
          });
        }, { figureSel: sel, transform: pose });
        frames.push(PNG.sync.read(await fig.screenshot()));
      }
      await page.evaluate((figureSel) => {
        document.querySelectorAll(`${figureSel} .casel-cloud`).forEach((cloud) => { cloud.style.visibility = 'hidden'; });
      }, sel);
      const hidden = PNG.sync.read(await fig.screenshot());
      await page.evaluate((figureSel) => {
        document.querySelectorAll(`${figureSel} .casel-cloud`).forEach((cloud) => { cloud.style.visibility = ''; });
      }, sel);
      for (const rect of rects) {
        let covered = 0;
        const x0 = Math.max(0, Math.floor(rect.left));
        const y0 = Math.max(0, Math.floor(rect.top));
        const x1 = Math.min(hidden.width - 1, Math.ceil(rect.right));
        const y1 = Math.min(hidden.height - 1, Math.ceil(rect.bottom));
        for (const shown of frames) {
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const i = (shown.width * y + x) << 2;
              const dr = Math.abs(shown.data[i] - hidden.data[i]);
              const dg = Math.abs(shown.data[i + 1] - hidden.data[i + 1]);
              const db = Math.abs(shown.data[i + 2] - hidden.data[i + 2]);
              if (dr > 28 || dg > 28 || db > 28) covered += 1;
            }
          }
        }
        if (covered > 4) fail(`sel-insights.html ${vp.name}: cloud covers ${rect.name}`);
      }
    }
    if (vp.width > 600) {
      const fig = page.locator('#ch1 .casel-figure-marked');
      await page.evaluate(() => {
        document.querySelectorAll('#ch1 .casel-cloud').forEach((cloud) => {
          cloud.style.animation = 'none';
          cloud.style.transform = 'none';
        });
        document.querySelectorAll('#ch1 .casel-sticker img').forEach((img) => {
          img.style.animation = 'none';
          img.style.transform = 'translateY(-12px) rotate(3deg)';
        });
      });
      const withMeerkats = PNG.sync.read(await fig.screenshot());
      await page.evaluate(() => {
        document.querySelectorAll('#ch1 .casel-sticker').forEach((el) => { el.style.visibility = 'hidden'; });
      });
      const withoutMeerkats = PNG.sync.read(await fig.screenshot());
      const cloudBox = await page.evaluate(() => {
        const figBox = document.querySelector('#ch1 .casel-figure-marked').getBoundingClientRect();
        const box = document.querySelector('#ch1 .casel-cloud-right').getBoundingClientRect();
        return { left: box.left - figBox.left, top: box.top - figBox.top, right: box.right - figBox.left, bottom: box.bottom - figBox.top };
      });
      let overlap = 0;
      const x0 = Math.max(0, Math.floor(cloudBox.left));
      const y0 = Math.max(0, Math.floor(cloudBox.top));
      const x1 = Math.min(withMeerkats.width - 1, Math.ceil(cloudBox.right));
      const y1 = Math.min(withMeerkats.height - 1, Math.ceil(cloudBox.bottom));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const i = (withMeerkats.width * y + x) << 2;
          const dr = Math.abs(withMeerkats.data[i] - withoutMeerkats.data[i]);
          const dg = Math.abs(withMeerkats.data[i + 1] - withoutMeerkats.data[i + 1]);
          const db = Math.abs(withMeerkats.data[i + 2] - withoutMeerkats.data[i + 2]);
          if (dr > 28 || dg > 28 || db > 28) overlap += 1;
        }
      }
      if (overlap > 4) fail(`sel-insights.html ${vp.name}: right cloud touches a meerkat`);
    }
    checks += 1;
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}

if (!process.exitCode) {
  const browser2 = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    await compareIndexWithMain(browser2);
  } finally {
    await browser2.close();
  }
}

if (process.exitCode) {
  console.error(`visual check failed after ${checks} renders`);
} else {
  console.log(`visual check passed: ${checks} renders`);
}
