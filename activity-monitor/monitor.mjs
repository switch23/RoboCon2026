import { SignalProcessor, demoSample } from './signal.mjs';

const $ = id => document.getElementById(id);
const canvas = $('wave');
const ctx = canvas.getContext('2d');
const processor = new SignalProcessor();
let source = 'real';
let mode = 'centered';
let points = [];
let lastArrival = 0;
let latestTime = 0;
let latestSequence = null;
let currentSession = null;
let forceGap = true;
let serverConnected = false;
let status = { phase: 'waiting', sampleCount: 0, sampleHz: 0, ageMs: null };
let demoStart = 0;
let nextDemoTime = 0;
let demoCount = 0;
let width = 1;
let height = 1;
let frameTime = 0;

function resetSignal() {
  points = [];
  processor.reset();
  lastArrival = 0;
  latestSequence = null;
  forceGap = true;
  $('value').textContent = '—';
}
function addSample(sample) {
  const point = processor.push(sample);
  point.gap ||= forceGap || (latestSequence !== null && sample.seq !== undefined && sample.seq !== latestSequence + 1);
  if (sample.seq !== undefined) latestSequence = sample.seq;
  forceGap = false;
  points.push(point);
  latestTime = point.t;
  points = points.filter(p => p.t > latestTime - 12000).slice(-2400);
}

const phases = {
  waiting: ['スマホ未接続', 'スマホからの信号を待っています', '右の接続手順から、センサー取得を開始してください。'],
  starting: ['センサー待機中', '接続済み・センサーの値を待っています', 'スマホ側の権限と、画面が前面にあることを確認してください。'],
  paused: ['スマホが背面・一時停止', 'センサー取得が一時停止しています', 'スマホの取得ページを前面に戻してください。'],
  stopped: ['取得停止', 'スマホ側で取得を停止しました', 'スマホの「取得開始」で再開できます。'],
  unavailable: ['センサー取得不可', '有効なセンサーデータがありません', 'スマホ側のメッセージと権限設定を確認してください。'],
  stale: ['受信が途切れています', 'データの受信が途切れています', '画面ロック・Wi-Fi接続・スマホの取得状態を確認してください。'],
};
function updateReadings(now) {
  const isDemo = source === 'demo';
  const elapsed = lastArrival ? now - lastArrival : Infinity;
  const live = isDemo || (serverConnected && status.phase === 'live' && elapsed < 1500);
  const point = points.at(-1);
  $('value').textContent = live && point ? point[mode].toFixed(2) : '—';
  $('rate').textContent = isDemo ? '50.0' : live && status.sampleHz > 0 ? status.sampleHz.toFixed(1) : '—';
  $('count').textContent = (isDemo ? demoCount : status.sampleCount || 0).toLocaleString('ja-JP');
  const receivedAge = isDemo ? 0 : status.ageMs === null ? null : Math.max(status.ageMs, Number.isFinite(elapsed) ? elapsed : 0);
  $('age').textContent = receivedAge === null ? '—' : receivedAge < 1000 ? `${Math.round(receivedAge)} ms` : `${(receivedAge / 1000).toFixed(1)} s`;
  const pill = $('connection');
  pill.className = `connection-pill${isDemo ? ' demo' : live ? ' live' : !serverConnected ? ' error' : ''}`;
  pill.textContent = isDemo ? '人工データを再生中' : live ? '実機データ受信中' : !serverConnected ? 'サーバーへ再接続中' : (phases[status.phase] || phases.stale)[0];
  $('empty-state').hidden = live && points.length > 0;
  if (!live) {
    const info = !serverConnected ? ['', 'サーバーとの接続が切れています', 'サーバーの起動状態を確認してください。自動的に再接続します。'] : phases[status.phase] || phases.stale;
    $('empty-title').textContent = info[1];
    $('empty-message').textContent = info[2];
  }
  const clipped = point && live && (mode === 'centered' ? Math.abs(point.centered) > 6 : point.raw > 20);
  $('scale-label').textContent = `${mode === 'centered' ? '縦軸 ±6' : '縦軸 0–20'} m/s² · ${clipped ? '現在値は表示範囲外' : '固定スケール'}`;
}
function draw(now) {
  ctx.clearRect(0, 0, width, height);
  const pad = { l: 44, r: 17, t: 32, b: 29 };
  const w = width - pad.l - pad.r;
  const h = height - pad.t - pad.b;
  if (w < 1 || h < 1) return;
  const min = mode === 'centered' ? -6 : 0;
  const max = mode === 'centered' ? 6 : 20;
  const yOf = value => pad.t + (max - value) / (max - min) * h;
  ctx.font = '10px Consolas, monospace';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#668089';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let j = 0; j <= 4; j++) {
    const value = min + (max - min) * j / 4;
    const y = yOf(value);
    ctx.strokeStyle = value === 0 && mode === 'centered' ? '#335047' : '#203139';
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(width - pad.r, y); ctx.stroke();
    ctx.fillText(String(value), pad.l - 10, y);
  }
  ctx.textBaseline = 'top';
  for (let j = 0; j <= 10; j++) {
    const x = pad.l + w * j / 10;
    ctx.strokeStyle = j % 2 === 0 ? '#203139' : '#17262d';
    ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, height - pad.b); ctx.stroke();
    if (j % 2 === 0) { ctx.textAlign = j === 0 ? 'left' : j === 10 ? 'right' : 'center'; ctx.fillText(j === 10 ? 'NOW' : `${j - 10}s`, x, height - pad.b + 11); }
  }
  const end = source === 'demo' ? now - demoStart : latestTime + (lastArrival ? now - lastArrival : 0);
  const start = end - 10000;
  ctx.save();
  ctx.beginPath(); ctx.rect(pad.l, pad.t - 1, w, h + 2); ctx.clip();
  ctx.strokeStyle = source === 'demo' ? '#eaba7e' : '#8ce7be';
  ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
  ctx.shadowColor = source === 'demo' ? '#eaba7e55' : '#8ce7be55'; ctx.shadowBlur = 7;
  ctx.beginPath();
  let previous = null;
  for (const p of points) {
    if (p.t < start - 400 || p.t > end) continue;
    const x = pad.l + (p.t - start) / 10000 * w;
    const y = yOf(p[mode]);
    if (!previous || p.gap || p.t - previous.t > 400) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
    previous = p;
  }
  ctx.stroke(); ctx.restore();
}
new ResizeObserver(() => {
  const rect = canvas.getBoundingClientRect();
  width = rect.width; height = rect.height;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}).observe(canvas);

function frame(now) {
  if (now - frameTime >= 1000 / 30) {
    frameTime = now;
    if (source === 'demo') {
      const elapsed = now - demoStart;
      if (elapsed - nextDemoTime > 400) { nextDemoTime = elapsed; forceGap = true; }
      while (nextDemoTime <= elapsed) { addSample(demoSample(nextDemoTime)); demoCount++; nextDemoTime += 20; }
      lastArrival = now;
    }
    updateReadings(now); draw(now);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

for (const value of ['centered', 'raw']) $(value).addEventListener('click', () => {
  mode = value;
  for (const id of ['centered', 'raw']) { $(id).classList.toggle('selected', id === mode); $(id).setAttribute('aria-pressed', String(id === mode)); }
  $('axis-label').textContent = mode === 'centered' ? '基線からの変動 · m/s²' : '重力込みノルム · m/s²';
  $('formula').textContent = mode === 'centered' ? '√(x² + y² + z²) − 推定基線' : '√(x² + y² + z²)';
});
for (const input of document.querySelectorAll('input[name="source"]')) input.addEventListener('change', () => {
  if (!input.checked) return;
  source = input.value;
  resetSignal();
  const demo = source === 'demo';
  demoStart = performance.now(); nextDemoTime = 0; demoCount = 0;
  $('source-badge').textContent = demo ? '人工 / DEMO' : '実機 / LIVE';
  $('source-badge').classList.toggle('demo', demo);
  $('chart-watermark').textContent = demo ? 'SYNTHETIC / DEMO' : 'REAL SENSOR';
  $('chart-watermark').classList.toggle('demo', demo);
  $('source-help').textContent = demo ? '人工波形です。静止4秒・動作8秒・静止4秒を繰り返します。実センサーの値ではありません。' : 'スマホから届いた値だけを表示します。未接続時は空欄です。';
});
const stream = new EventSource('/api/events');
stream.onopen = () => { serverConnected = true; forceGap = true; };
stream.onerror = () => { serverConnected = false; forceGap = true; };
stream.addEventListener('status', e => {
  status = JSON.parse(e.data);
  if (source === 'real' && status.phase !== 'live') forceGap = true;
});
stream.addEventListener('reset', e => {
  currentSession = JSON.parse(e.data).session;
  if (source === 'real') resetSignal();
});
stream.addEventListener('samples', e => {
  const data = JSON.parse(e.data);
  if (source !== 'real' || data.source !== 'real') return;
  if (currentSession !== data.session) { currentSession = data.session; resetSignal(); }
  for (const sample of data.samples) addSample(sample);
  lastArrival = performance.now();
  status.phase = 'live'; status.ageMs = 0;
});
try {
  const response = await fetch('/api/config');
  if (!response.ok) throw new Error('設定を取得できません');
  const config = await response.json();
  $('phone-url').value = config.phoneUrl || 'サーバーの設定が必要です';
} catch { $('phone-url').value = 'サーバーへ接続できません'; }
$('copy-url').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('phone-url').value); $('copy-message').textContent = 'URLをコピーしました。スマホへ共有してください。'; }
  catch { $('phone-url').select(); $('copy-message').textContent = 'URLを選択しました。手動でコピーしてください。'; }
});
