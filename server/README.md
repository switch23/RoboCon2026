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
| `sensor-api/` | iPhone向けの `POST /sensor`（今は仮実装） |

`dog-api` と `sensor-api` は、`createServer(state)` で状態を差し替えられるので、単体でもテストできます。

## ポートとAPI

| ポート | パス | 用途 |
|---|---|---|
| HTTP 8000 | `GET /event` | PiDogのポーリング先。`{"event":0\|1\|null}` を返す |
| HTTPS 8443 | `POST /sensor` | iPhoneからの加速度を受け取る |

- `event` の値の意味は、`1` がActive、`0` がIdle、`null` が判定できない状態です。サーバを起動した直後は `null` です。
- `POST /sensor` は今は仮実装で、1サンプル（`{"t","x","y","z"}`）ずつ受け取ります。
  - 判定は、合成加速度から時定数1秒の基線を差し引き、差の絶対値が1.0 m/s²以上なら `1` とします。
  - 複数のサンプルをまとめて受け取る形にする作業と、判定ロジックの見直しは、これから行います。
- `POST /sensor` はHTTPSでしか受け付けません。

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

- `CERT_FILE` と `KEY_FILE` を指定しないと、HTTPだけで起動します。この場合、iPhoneからは送れません。
- 指定したファイルを読めないときは、起動に失敗します。
- 証明書と秘密鍵は、リポジトリの外に置いてください。念のため、`.gitignore` で `*.pem` と `*.key` を除外しています。
- 証明書の作り方は、PR #15のPoCのREADME（「本番前の準備手順」）を参照してください。

PiDog側では、`PIDOG_EVENT_API_BASE_URL=http://<PC名>.local:8000` と指定します。

## テスト

```powershell
cd server
npm test
```
