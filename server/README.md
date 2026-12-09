# サーバ

iPhoneから加速度を受け取って活動状態（Active／Idle）を判定し、PiDogへ渡すNode.jsサーバです。
1つのプロセスでHTTPとHTTPSを起動し、活動状態はメモリで持ちます。起動するたびに、空の状態（`null`）から始まります。

要件と仕様は [docs/server-requirements.md](../docs/server-requirements.md) を参照してください。

## 構成

| ファイル | 役割 |
|---|---|
| `main.mjs` | エントリポイント。HTTPとHTTPSを起動する |
| `config.mjs` | 環境変数から設定を読む |
| `activity-state.mjs` | 活動状態 `0`、`1`、`null` をメモリで持つ。値が変わると通知する |
| `http-util.mjs` | JSONの応答、ルーティングなどの共通処理 |
| `dog-api/` | PiDog向けの `GET /event` |
| `sensor-api/server.mjs` | iPhone向けの `POST /sensor`。サンプルのまとまりを受け取って検証する |
| `sensor-api/receiver.mjs` | まとまりを判定器に通して状態へ反映する。途絶も判定する |
| `sensor-api/detector.mjs` | 判定器。`seq` の管理、リセット、ウォームアップ、Active／Idleの判定（今は仮実装） |
| `phone/handler.mjs` | iPhoneのページ `/phone` を配信する。設定をHTMLに埋め込む |
| `phone/index.html`、`phone/phone.mjs` | iPhoneのページ。加速度の取得、送信、画面ロックの防止 |
| `phone/sample-buffer.mjs`、`phone/sender.mjs` | サンプルを作る・溜める処理と、送る処理。DOMに依存しないので、Nodeでテストできる |
| `setup/handler.mjs` | iPhoneに登録するルート証明書を、`/setup` で配信する |
| `presenter/hub.mjs` | 表示画面へのSSE `GET /api/events`。`samples` と `activity` を中継する |
| `presenter/handler.mjs` | 表示画面 `/presenter/` を配信する。`activity-monitor/` のうち、画面が読むファイルだけ。`/presenter/setup-data.js`（接続ガイドのURLとQR）は毎回作る |
| `presenter/setup-info.mjs` | 接続ガイドページ用に、URLとQRコード（SVG）を作る。QRの生成は `vendor/qrcode-generator/`（MIT、取り込みコピー）を使う |

`dog-api` と `sensor-api` は、`createServer(state)` で状態を差し替えられるので、単体でもテストできます。

## ポートとAPI

| ポート | パス | 用途 |
|---|---|---|
| HTTP 8000 | `GET /event` | PiDogのポーリング先。`{"event":0\|1\|null}` を返す |
| HTTP 8000 | `GET /presenter/` | 表示画面（`/presenter` は `/presenter/` へ転送する）。`monitor.js` などは起動時に読むので、`node build-monitor.mjs` のあとはサーバを再起動する |
| HTTP 8000 | `GET /api/events` | 表示画面へのSSE。下記 |
| HTTP 8000 | `GET /setup` | ルート証明書 `rootCA.pem` だけを返す（iPhoneに1回だけ登録する） |
| HTTPS 8443 | `GET /phone` | iPhoneのページ |
| HTTPS 8443 | `POST /sensor` | iPhoneからの加速度を受け取る |

- `event` の値の意味は、`1` がActive、`0` がIdle、`null` が判定できない状態です。サーバを起動した直後は `null` です。
- `/phone` と `POST /sensor` は、HTTPSでしか受け付けません。iPhoneのSafariは、HTTPSでないと加速度を取らせないためです。

### `GET /api/events`（SSE）

| イベント | 中身 | 送るタイミング |
|---|---|---|
| `activity` | `{"event":0\|1\|null}`（PiDogに見せている状態） | 接続した直後と、変わったとき |
| `samples` | `{t,seq,x,y,z}` の配列をそのまま | `POST /sensor` を受け取るたび。接続した直後は、直近10秒分を1回で送る |

- 15秒ごとに `: ping` を送ります。
- 未送信の量が256KiBを超えたクライアントは切り離します。受信と判定は止めません。
- 確認: `curl -N http://localhost:8000/api/events`

### `GET /setup`

- `CAROOT` のフォルダにある `rootCA.pem` だけを返します。同じフォルダにある認証局の秘密鍵 `rootCA-key.pem` は、決して返しません。
- ファイルはリクエストのたびに読みます。そのため、サーバを起動したあとに証明書を作っても配信できます。
- ファイルが無いときは404を返します。

### `GET /phone`

- サーバはHTMLを返すときに、iPhone側の設定（`PHONE_BUFFER_MS`、`PHONE_SEND_INTERVAL_MS`）を埋め込みます。
- 「開始」を押すと、iPhoneは次の順に動きます。
  1. モーションへのアクセスの許可を求める（`DeviceMotionEvent.requestPermission()`）。
  2. 約60Hzで加速度を取り、`PHONE_SEND_INTERVAL_MS` ごとにまとめて `POST /sensor` へ送る。
  3. 画面ロックを防止する（Wake Lock API）。ページが裏に回ると解除されるので、戻ったら取り直す。
- 送信は同時に1件だけです。前の送信が終わっていなければ、その回は送りません。
- 2秒応答がなければ送信を打ち切ります。
  - 通信の失敗と5xxのときは、そのまとまりをバッファに戻し、次の回に送り直します。
  - 4xxのときは、送り直しても通らないので捨てます。
- 送れずに溜まったサンプルは、最新の `t` から `PHONE_BUFFER_MS` より古いものを捨てます。
- 値が欠けたサンプルは送りません。
- 送る値は丸めます。時刻は0.1ms、加速度は0.0001 m/s²です。
- 画面には、最後に受け取った状態（Active／Idle／判定中）、送信済みと未送信の件数、エラーを表示します。

### `POST /sensor`

```json
{
  "samples": [
    {"t": 1000.0, "seq": 50, "x": 0.1, "y": 0.2, "z": 9.81},
    {"t": 1016.7, "seq": 51, "x": 0.1, "y": 0.3, "z": 9.79}
  ]
}
```

| 項目 | 内容 |
|---|---|
| `t` | iPhoneでの計測時刻（ミリ秒）。必ず増えていく |
| `seq` | サンプルの連番（0以上の整数）。ページを開くたびに0から振る |
| `x`, `y`, `z` | 重力を含む加速度（m/s²） |

- 応答は `{"event":0|1|null}` で、まとまりを反映したあとの状態を返します。
- 1件でも不正なサンプルがあると、まとまり全体を受け付けずに400を返します。
- 本文の上限は64KiBで、上限を超えると413を返します。
  - `PHONE_BUFFER_MS` の最大（5秒）まで溜めても収まります。120Hzで、値の桁数が最も多い場合でも収まることを、テストで確かめています。
- `seq` の扱い
  - `seq` が0に戻ったら、ページを開き直したとみなして判定器をリセットします。
  - `seq` が前に受けた値以下なら、再送による重複として捨てます。
  - ただし、`seq` が1000（60Hzで約16秒分）を超えて戻った場合は、開き直したとみなしてリセットします。開き直した直後の `seq=0` が届かなかったときに備えるためです。
- 判定できないときは `null` を返します。次の2つの場合です。
  - リセットしたあと、または計測が0.4秒を超えて途切れたあと、`WARMUP_MS` が経つまで。時間はサンプルの `t` で数えます。
  - `SENSOR_TIMEOUT_MS` を設定していて、その時間サンプルが届かなかったとき。サーバの時計で数え、判定器もリセットします。
- 判定は今は仮実装です。
  - 合成加速度から時定数1秒の基線を差し引き、差の絶対値が `ACTIVITY_THRESHOLD` 以上のサンプルが、直近 `ACTIVITY_HOLD_MS` 以内にあれば `1` とします。
  - 時間窓とヒステリシスによる本実装（#13）は、`detector.mjs` の `push()` と `reset()` の形を保ったまま差し替えます。

## かんたん起動（start.ps1）

Windowsでは、次の1コマンド（または `start.cmd` のダブルクリック）で、証明書の用意からサーバの起動までが終わります。Windows PowerShell 5.1 以降で動きます。

```powershell
cd server
.\start.cmd                 # 実行ポリシーに関係なく動く（.\start.ps1 でもよい）
.\start.cmd -DryRun         # 何も変更せず、やることだけを表示する
.\start.cmd -UseIp          # QRコードと案内のアドレスを、.local ではなくIPにする
.\start.cmd -Ip 192.168.43.10                              # 使うIPを指定する
.\start.cmd -Env ACTIVITY_THRESHOLD=0.5,WARMUP_MS=500      # 環境変数を足して起動する
```

行うこと：

1. Node.js（18以上）とmkcertを確認する。無ければ `winget` で入れる。
2. サーバ証明書を `%LOCALAPPDATA%\robocon-server\certs\` に用意する。
   - 対象の名前は `<PC名>.local`、`localhost`、`127.0.0.1`、`::1`、PCのIPv4アドレス。
   - PC名やIPが変わっていたら、証明書だけを作り直す。認証局は再利用するので、iPhoneのプロファイルは入れ直さなくてよい。
   - IPは、デフォルトゲートウェイを持つ物理アダプタから選ぶ（Hyper-Vなどの仮想アダプタは除く）。複数あるときは先頭を使い、`-Ip` で指定できる。
3. ネットワークとファイアウォールを診断する。**警告を出すだけで、規則は作らない。**
   - ネットワークが「パブリック」のとき、変更用のコマンドを表示する。
   - 受信を遮断する規則があるとき（ダイアログで「キャンセル」を押すと作られる）、無効化のコマンドを表示する。
4. `CERT_FILE` と `KEY_FILE` を設定して、`node main.mjs` を起動する。接続先のURLとPiDog側のコマンドも表示する。

初回の起動時にWindowsのダイアログが出たら、プライベート ネットワークで「許可」を選ぶ。
テザリングでIPが変わっても、`.local` で開く限り影響はない。IPで開く予備の接続を使うときは、起動し直すだけで証明書が作り直される。

以下は、スクリプトを使わずに手で行う場合の手順です。

## 本番前の準備（本番用のPCで1回だけ）

1. mkcertを入れる。

   ```powershell
   winget install FiloSottile.mkcert
   ```

2. サーバ証明書を作る。証明書と秘密鍵の置き場所は、リポジトリの外にする。
   - 認証局は、初回の実行時に `mkcert -CAROOT` のフォルダ（既定は `%LOCALAPPDATA%\mkcert`）に作られる。
   - `mkcert -install` は要らない。PC自身は、この認証局を信頼する必要がないため。

   ```powershell
   mkcert -cert-file <リポジトリ外>\server.pem -key-file <リポジトリ外>\server-key.pem <PC名>.local localhost 127.0.0.1 ::1 <PCのIP>
   ```

3. サーバを起動する（下の「起動」を参照）。
   - Windowsのファイアウォールが、Node.jsの通信を許可するかを聞いてきたら、許可する。
4. iPhoneのSafariで `http://<PC名>.local:8000/setup` を開き、プロファイルをインストールする。
   1. 設定 → ダウンロード済みのプロファイル → インストール。
   2. 設定 → 一般 → 情報 → 証明書信頼設定 で、mkcertのルート証明書をオンにする。
5. iPhoneで `https://<PC名>.local:8443/phone` を開く。警告が出ずに開けることを確かめる。
6. 「開始」を押して、モーションへのアクセスを許可する。「送信済み」が増えることを確かめる。

**デモ後の片付け**
- iPhoneのプロファイルを削除します。設定 → 一般 → VPNとデバイス管理 → mkcertのプロファイル → 「プロファイルを削除」。
- 認証局の秘密鍵 `rootCA-key.pem` は、PCの外へ出さないでください。

経緯と、会場のネットワークで確かめる点は、PR #15のPoCのREADMEを参照してください。

## 起動

Node.jsの標準モジュールだけで動きます。`npm install` は要りません。

```powershell
cd server
$env:CERT_FILE = "<リポジトリ外>\server.pem"
$env:KEY_FILE  = "<リポジトリ外>\server-key.pem"
npm start
```

起動すると、iPhoneとPiDogで使うURLと、各パラメータの値がログに出ます。

| 環境変数 | 既定値 | 内容 |
|---|---|---|
| `HOST` | `::` | 待ち受けるアドレス。既定ではIPv4とIPv6の両方で待ち受ける。IPv6が使えないPCでは、警告を出してIPv4（`0.0.0.0`）だけで待ち受ける |
| `HTTP_PORT` | `8000` | HTTPのポート |
| `HTTPS_PORT` | `8443` | HTTPSのポート |
| `CERT_FILE` | なし | サーバ証明書（PEM）のパス。`KEY_FILE` と組で指定する |
| `KEY_FILE` | なし | サーバ証明書の秘密鍵（PEM）のパス |
| `PUBLIC_HOST` | `<PC名>.local` | 接続ガイドのQRコードと起動ログに出すPCのアドレス |
| `CAROOT` | `%LOCALAPPDATA%\mkcert` | `/setup` で配る `rootCA.pem` があるフォルダ。`mkcert -CAROOT` と同じ場所にする |
| `ACTIVITY_THRESHOLD` | `1` | Activeとみなす、基線との差の絶対値（m/s²） |
| `ACTIVITY_HOLD_MS` | `1500` | しきい値を超えてから、Activeを保つ時間（ms）。0なら1サンプルごとに判定 |
| `WARMUP_MS` | `1000` | リセットしてから判定を始めるまでの時間（ms）。その間は `null` |
| `SENSOR_TIMEOUT_MS` | `0` | サンプルが届かないと途絶とみなして `null` にするまでの時間（ms）。`0` のときは判定しない |
| `PHONE_BUFFER_MS` | `2000` | iPhoneで送れずに溜まったサンプルを残す時間（ms、最大5000） |
| `PHONE_SEND_INTERVAL_MS` | `100` | iPhoneから送る間隔（ms、20〜1000） |

- `CERT_FILE` と `KEY_FILE` を指定しないと、HTTPだけで起動します。この場合、iPhoneからは送れません。
- 指定したファイルを読めないときは、起動に失敗します。
- iPhone側の設定（`PHONE_*`）を変えたら、サーバを再起動したあと、iPhoneのページを再読み込みしてください。
- 会場での調整方法は [docs/venue-tuning.md](../docs/venue-tuning.md) にまとめています。症状からパラメータを探せます。
- 証明書と秘密鍵は、リポジトリの外に置いてください。念のため、`.gitignore` で `*.pem` と `*.key` を除外しています。

PiDog側では、`PIDOG_EVENT_API_BASE_URL=http://<PC名>.local:8000` と指定します。

## テスト

```powershell
cd server
npm test
```

iPhoneのページは、DOMに依存しない部分（`sample-buffer.mjs` と `sender.mjs`）をテストしています。
加速度の取得と画面ロックの防止は、iPhoneの実機で確かめてください。
