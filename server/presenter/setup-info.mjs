import qrcode from '../vendor/qrcode-generator/qrcode.mjs';

// 接続ガイドページ（activity-monitor の先頭ページ）に渡す、URLとQRコード。
// slides-data.js と同じく、グローバル変数を定義するスクリプトとして配信する（file:// でも読める）。
//   globalThis.INNU_SETUP = { setupUrl, phoneUrl, setupQr, phoneQr } | null
// URLが決まっていない項目（HTTPS未起動のphoneUrlなど）は null。

export function createQrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
}

export function createSetupScript(info) {
  const data = info
    ? {
        setupUrl: info.setupUrl ?? null,
        phoneUrl: info.phoneUrl ?? null,
        setupQr: info.setupUrl ? createQrSvg(info.setupUrl) : null,
        phoneQr: info.phoneUrl ? createQrSvg(info.phoneUrl) : null,
      }
    : null;
  return `globalThis.INNU_SETUP = ${JSON.stringify(data)};\n`;
}
