# スマホ加速度モニター（画面のみ）

スマホの3軸加速度を合成し、直近10秒を1本の波形として描画するHTMLモニターです。
サーバー、スマホ側の取得画面、証明書、歩行判定、PiDog制御は含みません。

## ファイル

- `monitor.html`: モニター画面
- `monitor.mjs`: Canvas描画、表示切替、SSE受信
- `signal.mjs`: 3軸合成、基線除去、人工デモ波形
- `style.css`: スタイル（元PoC共通CSSのためスマホ画面向け定義も含みます）

## 表示

このディレクトリを任意のHTTP静的ファイルサーバーで配信し、`monitor.html` を開きます。
ES Modulesを使うため、HTMLファイルの直接ダブルクリックではなくHTTPで開いてください。
外部ライブラリやビルドは不要です。

バックエンド未接続でも「デモデータ」を選ぶと人工波形を確認できます。
デモは実センサーの値ではありません。実機データから自動的にデモへは切り替えません。

## 実データ表示に必要なAPI

画面と同じオリジンのルートに以下のAPIが必要です。現時点では画面のみを収録しています。

- `GET /api/config`: `{ "phoneUrl": "https://PCのIP:8443/phone" }` を返します。
- `GET /api/events`: Server-Sent Eventsで次の名前付きイベントを配信します。

`status`（接続時と定期更新）:

```json
{"phase":"live","sampleCount":100,"sampleHz":50,"ageMs":20}
```

`phase` は `waiting` / `starting` / `live` / `paused` / `stopped` / `unavailable` / `stale`。
ここでの `stopped` はセンサー取得停止を表し、人間の歩行停止判定ではありません。

`samples`（サンプル受信時）:

```json
{"source":"real","session":"session-id","samples":[{"t":1000,"seq":50,"x":0.1,"y":0.2,"z":9.81}]}
```

`t` はスマホの単調増加する計測時刻（ミリ秒）、`seq` はサンプルの連番、XYZは重力込みの加速度（m/s²）。
`reset` イベントには `{ "session": "session-id" }` を渡します。
サーバーは `Content-Type: text/event-stream` で、`event: 名前` と `data: JSON` を空行で区切って送信します。

## 波形

- 重力込み: `sqrt(x² + y² + z²)`。静止時は約9.8 m/s²。
- 基線除去: 上記合成値から時定数1秒の推定基線を差し引きます。3軸の重力ベクトル除去とは異なります。
- データ欠落区間は線を分断し、1.5秒以上サンプルが届かなければ欠測として表示します。