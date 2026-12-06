// 送る前のサンプルを作って溜める。iPhoneのページとNodeのテストの両方で使う（DOMに依存しない）。

function round(value, digits) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

// 端末の値からサンプル {t, seq, x, y, z} を作る。値が欠けていれば null を返す（送らない）。
// - seq はページを開いてから0、1、2…と振る。
// - t は必ず増やす。同じ時刻が続くと、サーバは計測の途切れとみなすため。
// - 本文を小さくするため、t は0.1ms、加速度は0.0001 m/s²に丸める（センサーの誤差より十分細かい）。
export function createSampleMaker() {
  let seq = 0;
  let lastT = -Infinity;

  return (rawT, { x, y, z } = {}) => {
    if (![rawT, x, y, z].every(Number.isFinite)) return null;
    const t = Math.max(round(rawT, 1), round(lastT + 0.1, 1));
    lastT = t;
    return { t, seq: seq++, x: round(x, 4), y: round(y, 4), z: round(z, 4) };
  };
}

//
// 送れずに溜まったときは、最新の t から bufferMs より古いサンプルを捨てる。
// 通信が戻ったときに古い動きをまとめて送らず、サーバの本文の上限も超えないようにするため。
export function createSampleBuffer({ bufferMs }) {
  let samples = [];

  function trim() {
    if (samples.length === 0) return;
    const oldest = samples.at(-1).t - bufferMs;
    const firstKept = samples.findIndex((sample) => sample.t >= oldest);
    if (firstKept > 0) samples = samples.slice(firstKept);
  }

  return {
    push(sample) {
      samples.push(sample);
      trim();
    },
    // 溜まっているサンプルをすべて取り出す。
    take() {
      const taken = samples;
      samples = [];
      return taken;
    },
    // 送れなかったサンプルを先頭に戻す（その間に溜まった分より前に並ぶ）。
    restore(batch) {
      samples = batch.concat(samples);
      trim();
    },
    get size() {
      return samples.length;
    },
  };
}
