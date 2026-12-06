// PiDogに見せる活動状態をメモリで持つ。
//   1: Active / 0: Idle / null: 判定できない（起動直後、再接続直後など）
// プロセスを再起動すると null から始まる（状態ファイルは使わない）。

function isActivityEvent(value) {
  return value === 0 || value === 1 || value === null;
}

export function createActivityState() {
  let current = null;
  const listeners = new Set();

  function get() {
    return current;
  }

  // 値が変わったときだけ購読者へ通知し、true を返す。
  function set(event) {
    if (!isActivityEvent(event)) {
      throw new TypeError('event must be 0, 1, or null');
    }
    if (event === current) return false;
    current = event;
    for (const listener of listeners) {
      try {
        listener(event);
      } catch (error) {
        // 通知先の不具合で、受信と判定を止めない。
        console.error('Activity state listener failed:', error);
      }
    }
    return true;
  }

  // 変化の通知を受け取る。戻り値の関数で解除する。
  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { get, set, subscribe };
}
