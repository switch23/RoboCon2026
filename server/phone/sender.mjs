// 溜まったサンプルを POST /sensor へ送る。iPhoneのページとNodeのテストの両方で使う（DOMに依存しない）。
//
// - 同時に送るのは1件だけ。前の送信が終わっていなければ、その回は送らない。
// - timeoutMs で打ち切る。通信の失敗とサーバの5xxは、サンプルをバッファへ戻して次の回に送り直す。
// - 4xx（不正な本文、大きすぎる本文）は送り直しても通らないので、そのまとまりを捨てる。
//
// sendOnce() の戻り値：
//   'skipped'（送るものがない、または送信中） / 'sent' / 'retry'（戻した） / 'dropped'（捨てた）
export function createSender({
  buffer,
  endpoint = '/sensor',
  timeoutMs = 2000,
  fetchFn = (...args) => globalThis.fetch(...args),
  onResponse = () => {},
  onError = () => {},
}) {
  let inFlight = false;

  async function sendOnce() {
    if (inFlight || buffer.size === 0) return 'skipped';

    inFlight = true;
    const batch = buffer.take();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ samples: batch }),
        signal: controller.signal,
      });
      if (response.ok) {
        const { event } = await response.json();
        onResponse({ event, count: batch.length });
        return 'sent';
      }
      if (response.status >= 400 && response.status < 500) {
        onError(new Error(`HTTP ${response.status}（${batch.length}件を破棄）`));
        return 'dropped';
      }
      buffer.restore(batch);
      onError(new Error(`HTTP ${response.status}`));
      return 'retry';
    } catch (error) {
      buffer.restore(batch);
      onError(controller.signal.aborted ? new Error(`${timeoutMs}msで応答なし`) : error);
      return 'retry';
    } finally {
      clearTimeout(timer);
      inFlight = false;
    }
  }

  return {
    sendOnce,
    get inFlight() {
      return inFlight;
    },
  };
}
