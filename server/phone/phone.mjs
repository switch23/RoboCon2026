// iPhone（Safari）で加速度を取り、まとめてサーバへ送る。
// 設定（bufferMs、sendIntervalMs、requestTimeoutMs）はサーバがHTMLに埋め込む。

import { createSampleBuffer, createSampleMaker } from './sample-buffer.mjs';
import { createSender } from './sender.mjs';

const config = JSON.parse(document.getElementById('config').textContent);
const $ = (id) => document.getElementById(id);

const EVENT_LABELS = { 1: 'Active', 0: 'Idle', null: '判定中' };

const buffer = createSampleBuffer({ bufferMs: config.bufferMs });
const makeSample = createSampleMaker();
let sentCount = 0;
let started = false;
let wakeLock = null;

const sender = createSender({
  buffer,
  timeoutMs: config.requestTimeoutMs,
  onResponse({ event, count }) {
    sentCount += count;
    $('sent').textContent = String(sentCount);
    $('event').textContent = EVENT_LABELS[event] ?? '-';
    $('event').dataset.event = String(event);
    $('error').textContent = '-';
  },
  onError(error) {
    $('error').textContent = `${new Date().toLocaleTimeString('ja-JP')} ${error.message ?? error}`;
  },
});

function onMotion(event) {
  // 端末が値を返さなかったサンプルは送らない（makeSample が null を返す）。
  const sample = makeSample(event.timeStamp || performance.now(), event.accelerationIncludingGravity ?? {});
  if (sample) buffer.push(sample);
}

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) {
    $('wake').textContent = '非対応（自動ロックをオフにしてください）';
    return;
  }
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    $('wake').textContent = '防止中';
    wakeLock.addEventListener('release', () => {
      $('wake').textContent = '解除された';
    });
  } catch (error) {
    $('wake').textContent = `失敗: ${error.message}`;
  }
}

async function start() {
  $('start').disabled = true;
  try {
    if (typeof DeviceMotionEvent === 'undefined') {
      throw new Error('この端末では加速度を取れません');
    }
    if (typeof DeviceMotionEvent.requestPermission === 'function') {
      $('status').textContent = '許可を待っています';
      const permission = await DeviceMotionEvent.requestPermission();
      if (permission !== 'granted') {
        throw new Error('モーションへのアクセスが許可されませんでした');
      }
    }
  } catch (error) {
    $('status').textContent = error.message;
    $('start').disabled = false;
    return;
  }

  started = true;
  window.addEventListener('devicemotion', onMotion);
  setInterval(() => {
    sender.sendOnce();
    $('pending').textContent = String(buffer.size);
  }, config.sendIntervalMs);
  $('status').textContent = '送信中';
  $('start').textContent = '送信中';
  await requestWakeLock();
}

// 画面ロックの防止は、ページが裏に回ると解除される。戻ったら取り直す。
document.addEventListener('visibilitychange', () => {
  if (started && document.visibilityState === 'visible') requestWakeLock();
});

$('insecure').hidden = window.isSecureContext;
$('start').addEventListener('click', start);
