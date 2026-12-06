# Dog API

PiDogの `GET /event` ポーリング先となるNode.js APIです。活動状態は [server/activity-state.mjs](../activity-state.mjs) の共有ファイルを通じて取得します。

## 起動

Node.js 18.2以降を使用し、このディレクトリで実行します。

```powershell
npm start
```

既定では `0.0.0.0:8000` で待ち受けます。ポートを変える場合は `PORT` 環境変数を設定してください。
PiDogから接続する場合、`PIDOG_EVENT_API_BASE_URL` にこのサーバーのホストを指定します（例: `http://<PCのIP>:8000`）。

## API

- `GET /event`: 現在の活動状態を `{"event":0}` または `{"event":1}` で返します。
- 状態更新は [sensor-api](../sensor-api/README.md) が担当します。このAPIの `POST /event` は `405 Method Not Allowed` を返します。

共有状態ファイルがまだ存在しない場合は `0`（非活動）を返します。状態ファイルはAPI再起動後も維持されます。

## テスト

```powershell
npm test
```
