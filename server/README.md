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

`dog-api` と `sensor-api` は、`createServer(state)` で状態を差し替えられるので、単体でもテストできます。

## ポートとAPI

| ポート | パス | 用途 |
|---|---|---|
| HTTP 8000 | `GET /event` | PiDogのポーリング先。`{"event":0\|1\|null}` を返す |
| HTTPS 8443 | `POST /sensor` | iPhoneからの加速度を受け取る |

- `event` の値の意味は、`1` がActive、`0` がIdle、`null` が判定できない状態です。サーバを起動した直後は `null` です。
- `POST /sensor` はHTTPSでしか受け付けません。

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
- 本文の上限は64KiBです。60Hzで5秒分（約300件）が入り、上限を超えると413を返します。
- `seq` の扱い
  - `seq` が0に戻ったら、ページを開き直したとみなして判定器をリセットします。
  - `seq` が前に受けた値以下なら、再送による重複として捨てます。
  - ただし、`seq` が1000（60Hzで約16秒分）を超えて戻った場合は、開き直したとみなしてリセットします。開き直した直後の `seq=0` が届かなかったときに備えるためです。
- 判定できないときは `null` を返します。次の2つの場合です。
  - リセットしたあと、または計測が0.4秒を超えて途切れたあと、`WARMUP_MS` が経つまで。時間はサンプルの `t` で数えます。
  - `SENSOR_TIMEOUT_MS` を設定していて、その時間サンプルが届かなかったとき。サーバの時計で数え、判定器もリセットします。
- 判定は今は仮実装です。
  - 合成加速度から時定数1秒の基線を差し引き、差の絶対値が `ACTIVITY_THRESHOLD` 以上なら `1` とします。
  - 時間窓とヒステリシスによる本実装（#13）は、`detector.mjs` の `push()` と `reset()` の形を保ったまま差し替えます。

## 起動

Node.jsの標準モジュールだけで動きます。`npm install` は要りません。

```powershell
cd server
$env:CERT_FILE = "<リポジトリ外>\server.pem"
$env:KEY_FILE  = "<リポジトリ外>\server-key.pem"
npm start
```

| 環境変数 | 既定値 | 内容 |
|---|---|---|
| `HOST` | `0.0.0.0` | 待ち受けるアドレス |
| `HTTP_PORT` | `8000` | HTTPのポート |
| `HTTPS_PORT` | `8443` | HTTPSのポート |
| `CERT_FILE` | なし | サーバ証明書（PEM）のパス。`KEY_FILE` と組で指定する |
| `KEY_FILE` | なし | サーバ証明書の秘密鍵（PEM）のパス |
| `ACTIVITY_THRESHOLD` | `1` | Activeとみなす、基線との差の絶対値（m/s²） |
| `WARMUP_MS` | `1000` | リセットしてから判定を始めるまでの時間（ms）。その間は `null` |
| `SENSOR_TIMEOUT_MS` | `0` | サンプルが届かないと途絶とみなして `null` にするまでの時間（ms）。`0` のときは判定しない |

- `CERT_FILE` と `KEY_FILE` を指定しないと、HTTPだけで起動します。この場合、iPhoneからは送れません。
- 指定したファイルを読めないときは、起動に失敗します。
- 起動時に、判定のパラメータをログに出します。会場で値を確かめるのに使ってください。
- 会場での調整方法は [docs/venue-tuning.md](../docs/venue-tuning.md) にまとめています。症状からパラメータを探せます。
- 証明書と秘密鍵は、リポジトリの外に置いてください。念のため、`.gitignore` で `*.pem` と `*.key` を除外しています。
- 証明書の作り方は、PR #15のPoCのREADME（「本番前の準備手順」）を参照してください。

PiDog側では、`PIDOG_EVENT_API_BASE_URL=http://<PC名>.local:8000` と指定します。

## テスト

```powershell
cd server
npm test
```
