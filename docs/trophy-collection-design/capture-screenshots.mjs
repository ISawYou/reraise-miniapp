import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const screenshots = path.join(root, 'screenshots');
const chromePath = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const mime = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(`${root}${path.sep}`) && file !== path.join(root, 'index.html')) throw new Error('bad path');
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('not found');
  }
});

const userData = await mkdtemp(path.join(tmpdir(), 'reraise-trophy-chrome-'));
let chrome;
let ws;
let nextId = 0;
const pending = new Map();

function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
    pending.set(id, message => { clearTimeout(timeout); message.error ? reject(new Error(message.error.message)) : resolve(message.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function waitFor(condition, timeoutMs = 10000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try { if (await condition()) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for Chrome DevTools');
}

async function capture(url, filename, scrollY = 0) {
  const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' });
  const target = await targetResponse.json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) pending.get(message.id)(message);
  });
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url });
  const ready = await send('Runtime.evaluate', {
    expression: `new Promise(resolve => { const done=()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))).then(()=>setTimeout(resolve,500)); if(document.readyState==='complete') done(); else addEventListener('load',done,{once:true}); })`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (ready.exceptionDetails) throw new Error(ready.exceptionDetails.text);
  if (scrollY) {
    await send('Runtime.evaluate', { expression: `scrollTo(0,${scrollY})` });
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  const metrics = await send('Runtime.evaluate', {
    expression: `JSON.stringify({viewport:innerWidth,document:document.documentElement.scrollWidth,pageHeight:document.documentElement.scrollHeight,height:innerHeight,scrollY,images:[...document.images].map(i=>{const src=i.currentSrc||i.src;const url=new URL(src);return{src:url.hostname==='127.0.0.1'?url.pathname:src,loaded:i.complete&&i.naturalWidth>0}})})`,
    returnByValue: true,
  });
  const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true });
  await writeFile(path.join(screenshots, filename), Buffer.from(screenshot.data, 'base64'));
  ws.close();
  return { filename, ...JSON.parse(metrics.result.value) };
}

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const httpPort = server.address().port;
chrome = spawn(chromePath, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  '--remote-debugging-port=0', `--user-data-dir=${userData}`, 'about:blank',
], { stdio: 'ignore' });
const portFile = path.join(userData, 'DevToolsActivePort');
await waitFor(async () => { try { await readFile(portFile); return true; } catch { return false; } });
const debugPort = Number((await readFile(portFile, 'utf8')).split('\n')[0]);
const version = await fetch(`http://127.0.0.1:${debugPort}/json/version`).then(r => r.json());
if (!version.webSocketDebuggerUrl) throw new Error('Missing Chrome DevTools browser socket');
const output = [];
try {
  const base = `http://127.0.0.1:${httpPort}/index.html`;
  output.push(await capture(`${base}?screen=profile`, 'profile-placement-390.png'));
  output.push(await capture(`${base}?screen=collection`, 'collection-overview-390.png'));
  output.push(await capture(`${base}?screen=collection`, 'collection-formats-390.png', 620));
  output.push(await capture(`${base}?screen=detail&format=bounty`, 'bounty-history-390.png'));
  output.push(await capture(`${base}?screen=concepts`, 'medal-concepts-390.png'));
  output.push(await capture(`${base}?screen=concepts`, 'concept-states-390.png', 500));
  output.push(await capture(`${base}?screen=concepts`, 'championship-concept-390.png', 1120));
  await writeFile(path.join(screenshots, 'browser-qa.json'), JSON.stringify({ browser: version.Browser, screens: output }, null, 2));
  console.log(JSON.stringify({ browser: version.Browser, screens: output }, null, 2));
} finally {
  ws?.close();
  const chromeExit = new Promise(resolve => chrome.once('exit', resolve));
  chrome.kill('SIGTERM');
  const killTimer = setTimeout(() => chrome.kill('SIGKILL'), 4000);
  await chromeExit;
  clearTimeout(killTimer);
  server.close();
  await rm(userData, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
