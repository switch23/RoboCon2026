// iPhoneから届いたサンプルのまとまりを判定器に通し、結果を活動状態へ反映する。
//
// timeoutMs > 0 のとき、サンプルが timeoutMs のあいだ届かなければ途絶とみなす。
// 状態を null にして判定器をリセットする（再開後は warmupMs の間 null）。
// 途絶の時間はサーバの時計で数える。timeoutMs = 0 なら途絶を判定しない。
export function createSensorReceiver({
  state,
  detector,
  timeoutMs = 0,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let timer = null;

  function onTimeout() {
    timer = null;
    detector.reset();
    state.set(null);
  }

  function restartTimer() {
    if (timeoutMs <= 0) return;
    if (timer !== null) clearTimer(timer);
    timer = setTimer(onTimeout, timeoutMs);
    // 途絶の見張りだけでプロセスを生かし続けない。
    timer?.unref?.();
  }

  // samples は検証済みの {t, seq, x, y, z} の配列。反映後の状態を返す。
  function receive(samples) {
    let latest;
    for (const sample of samples) {
      const result = detector.push(sample);
      if (result.accepted) latest = result.event;
    }
    if (latest !== undefined) {
      state.set(latest);
      restartTimer();
    }
    return state.get();
  }

  function close() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }

  return { receive, close };
}
