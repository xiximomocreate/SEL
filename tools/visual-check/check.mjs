import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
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

function startServer() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    const rel = url === '/' ? '/index.html' : url;
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) {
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
          }
          const warmCard = document.querySelector('.life-story-page .moment, .video-guide-page .card, .life-story-page #games .card');
          if (warmCard) {
            const cs = getComputedStyle(warmCard);
            if (cs.backgroundColor !== 'rgb(255, 248, 236)') issues.push(`card bg ${cs.backgroundColor}`);
            if (cs.borderTopColor !== 'rgb(233, 217, 198)') issues.push(`card border ${cs.borderTopColor}`);
            if (cs.boxShadow === 'none') issues.push('card shadow missing');
          }
          const expectedSize = window.innerWidth <= 480 ? '15.5px' : '16px';
          if (body.fontSize !== expectedSize) issues.push(`body size ${body.fontSize}`);
          const lh = parseFloat(body.lineHeight) / parseFloat(body.fontSize);
          if (Math.abs(lh - 1.85) > 0.02) issues.push(`body line-height ${body.lineHeight}`);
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
} finally {
  await browser.close();
  server.close();
}

if (process.exitCode) {
  console.error(`visual check failed after ${checks} renders`);
} else {
  console.log(`visual check passed: ${checks} renders`);
}
