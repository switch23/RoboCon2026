import { SignalProcessor } from '../../activity-monitor/signal.mjs';

// 再送による重複とみなす seq の幅。これより大きく seq が戻ったら、ページを開き直したとみなす。
// 60Hzで約16秒分。iPhone側でサンプルを溜めておく時間（数秒）より十分に長くとる。
export const RESEND_WINDOW = 1000;

// iPhoneから届くサンプルを1件ずつ受け取り、活動状態（1: Active / 0: Idle / null: 判定できない）を返す。
//
// - seq が0に戻ったら（または RESEND_WINDOW を超えて戻ったら）、ページを開き直したとみなしてリセットする。
// - それ以外で seq が前に受けた値以下なら、再送による重複として捨てる。
// - リセット後や計測の途切れ（signal.mjsのGAP_MS超）の後は、基線が落ち着くまでの warmupMs の間 null を返す。
// - 時間はすべてサンプルの t（iPhone側の計測時刻）で数える。
//
// 仮の判定：合成加速度から時定数 tauSeconds の基線を差し引き、差の絶対値が threshold 以上なら1。
// 時間窓とヒステリシスによる本実装（#13）は、push() と reset() の形を保ったまま差し替える。
export function createDetector({ threshold = 1, warmupMs = 1000, tauSeconds = 1 } = {}) {
  const processor = new SignalProcessor(tauSeconds);
  let lastSeq = null;
  let warmupStart = null;

  function reset() {
    processor.reset();
    lastSeq = null;
    warmupStart = null;
  }

  function isRestart(seq) {
    return seq === 0 || (lastSeq !== null && seq < lastSeq - RESEND_WINDOW);
  }

  // 戻り値 { accepted, event, centered }。accepted が false のサンプルは判定に使っていない。
  function push(sample) {
    if (isRestart(sample.seq)) {
      reset();
    } else if (lastSeq !== null && sample.seq <= lastSeq) {
      return { accepted: false, event: undefined, centered: undefined };
    }
    lastSeq = sample.seq;

    const { centered, gap } = processor.push(sample);
    if (gap) warmupStart = sample.t;

    const warmingUp = sample.t - warmupStart < warmupMs;
    const event = warmingUp ? null : Math.abs(centered) >= threshold ? 1 : 0;
    return { accepted: true, event, centered };
  }

  return { push, reset };
}
