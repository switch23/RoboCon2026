# PoC: iPhoneから `<PC名>.local` でサーバPCに届くか

サーバ用のWindows 11 PCに、iPhoneから `<PC名>.local`（mDNS）でアクセスできるかを実機で確かめた記録。
あわせて、HTTPSのページでiPhoneの加速度（DeviceMotion）が取れるところまで確認した。

実施日：2026-12-06。対象PCは `procyon`。

## 結論

- **`procyon.local` で届いた。** Bonjourの追加導入やネットワーク設定の変更は不要だった。
  - Windows 11標準のmDNS応答（DNS Clientサービス）が、PC名に応答している。
- **HTTPSの `/phone` で加速度が取れた。** mkcertのルート証明書をiPhoneに登録して信頼すると、警告なしで開けた。
  - `DeviceMotionEvent.requestPermission()` で許可すると、約60Hzで値が届き、`POST /sensor` でPCまで送れた。
- 本番も `.local` で進めてよい。ただし、会場のネットワークで同じことができるかは、当日のリハーサルで必ず確かめること。
  - あわせて、IPアドレスでもつなげられるように用意しておく（後述）。

## ファイル

- `server.mjs`：PoC用の最小サーバ。Node.js標準のモジュールだけで動き、追加パッケージは要らない。
  - HTTP `:8000`
    - `/`：到達確認のページ。Hostヘッダとアクセス元のIPを表示する。
    - `/setup`：ルート証明書 `rootCA.pem` **だけ**を配信する。
  - HTTPS `:8443`
    - `/phone`：許可ボタンと加速度の表示があるページ。取れた値は500msごとにまとめて `POST /sensor` へ送る。
    - `/sensor`：`{"samples":[{t,seq,x,y,z}]}` を受け取り、2秒ごとにログへ出す。
  - 証明書の場所は環境変数で変えられる。既定は次のとおりで、どちらもリポジトリの外にある。
    - `CAROOT`：既定は `%LOCALAPPDATA%\mkcert`
    - `CERT_DIR`：既定は `%LOCALAPPDATA%\robocon-poc-certs`。ここに `server.pem` と `server-key.pem` を置く。
  - サーバ証明書が無いときは、HTTPだけで起動する。

```powershell
node poc/local-mdns/server.mjs
```

## 実施した手順と結果

### 1. 事前確認（設定は読むだけで、変更していない）

| 項目 | 結果 |
|---|---|
| PC名 | `procyon` |
| 使っていたネットワーク | 有線LAN `100.64.1.26/24`（DHCPで取得）、ゲートウェイは `100.64.1.1`。Wi-Fiはつながっていない |
| ネットワークの種類 | **パブリック** |
| mDNS応答 | DNS Clientサービス（Dnscache）がUDP 5353で待ち受けている。レジストリやポリシーで止める設定は無い（`EnableMDNS` と `EnableMulticast` はどちらも未設定） |
| PC自身での名前解決 | `Resolve-DnsName procyon.local` で `100.64.1.26` と **`172.31.128.1`（Hyper-VのDefault Switch）** が返る。ほかにIPv6のリンクローカルアドレスも返る |
| ファイアウォール | 有効。mDNS（UDP受信）は、ドメイン／プライベート／パブリックのすべてで許可されていた。Node.jsを許可するルールは無かった |
| ほかのソフト | Node.js v26.14.0 は導入済みだった（依頼時の想定と違った）。mkcertとBonjourは未導入。opensslはGit付属のものがある |

### 2. HTTPの到達確認（ポート8000）

`0.0.0.0:8000` で待ち受け、2台のiPhoneから次の2つのURLを開いた。

- `http://100.64.1.26:8000/`
- `http://procyon.local:8000/`

| 端末 | アクセス元 | IPアドレスで開いた場合 | `procyon.local` で開いた場合 |
|---|---|---|---|
| 1台目（Safari） | 100.64.1.23 | 表示された | 表示された |
| 2台目（Edge for iOS） | 100.64.1.27 | 表示された | 表示された |

- サーバを起動したとき、Windowsが **Node.jsの通信を許可するか** を確認するダイアログを出し、ユーザーが許可した。
  - その結果、パブリックのネットワークで受信を許可する「Node.js JavaScript Runtime」のルールができた。これが無ければ、TCP 8000と8443への接続はファイアウォールで止められていたはず。
- `172.31.128.1`（Hyper-Vの仮想アドレス）も名前解決の結果に含まれていたが、iPhoneは正しく `100.64.1.26` に接続した。
- 両方とも届いたので、段階3（届かない場合の対処）は行っていない。

### 3. HTTPSと加速度の確認（ポート8443）

1. `winget install FiloSottile.mkcert` でmkcert v1.4.4を導入した（ユーザーの了承を得て実施。ダウンロードしたファイルのハッシュ値も一致した）。
2. 認証局とサーバ証明書を作った。

   ```powershell
   mkcert -cert-file $env:LOCALAPPDATA\robocon-poc-certs\server.pem `
          -key-file  $env:LOCALAPPDATA\robocon-poc-certs\server-key.pem `
          procyon.local localhost 127.0.0.1 ::1 100.64.1.26
   ```

   - 認証局は初回の実行時に `%LOCALAPPDATA%\mkcert` に作られる。サーバ証明書の有効期限は2029-03-06。
   - **`mkcert -install` は実行していない。** PC自身はこの認証局を信頼する必要がないので、Windowsの証明書ストアは変えていない。
3. PCから `curl --cacert rootCA.pem https://procyon.local:8443/phone` で200が返ることを確認した。
   - Windowsのcurl（schannel）は、mkcertの証明書に失効情報が無いことをエラーにする。そのため確認には `--ssl-no-revoke` が必要だった。iPhoneでは問題にならない。
4. iPhone（Safari、アクセス元は100.64.1.27）での操作：
   1. `http://procyon.local:8000/setup` を開くと、構成プロファイルのダウンロードを許可するか聞かれるので許可する。
   2. 設定 → ダウンロード済みのプロファイル → インストール。
   3. 設定 → 一般 → 情報 → 証明書信頼設定 で、mkcertのルート証明書をオンにする。
   4. `https://procyon.local:8443/phone` を開くと、**警告なしで表示された。**
   5. 「加速度を取得する」を押してモーションへのアクセスを許可すると、**x/y/zの値が表示され、変化した。**
5. サーバ側のログより：
   - 2秒あたり約120件、つまり**約60Hz**で `POST /sensor` にデータが届いた。
   - 500msごとにまとめて送る方式で、取りこぼしや送信エラーは無かった。
   - 静止させたときの値は、z ≈ −9.3 m/s²（重力を含む）だった。

## 見つかった問題と対処・注意点

| 問題・注意点 | 対処 |
|---|---|
| ネットワークの種類が「パブリック」なので、Node.jsへの受信は既定で止められる | 初回起動時のダイアログで許可した。本番のPCでも同じ許可が要る。会場でネットワークが変わると、そのたびに許可が要ることもある。リハーサルで確かめる |
| Hyper-Vの仮想アダプタのアドレス（`172.31.128.1`）も `procyon.local` として名前解決される | 今回は問題が起きなかった。ただし端末によっては届かないアドレスを選ぶ恐れがある。本番で不安定なら、ネットワーク アダプタの設定でvEthernetを無効にする（ユーザーが判断） |
| ブラウザのユーザーエージェント（UA）に書かれるiOSのバージョンは固定値（`iPhone OS 18_7`）で、実際の版とは限らない | iOSのバージョンはUAから判断しない。端末の設定画面で確認する |
| 2台目はEdge for iOSで開いていた | iOSのブラウザはどれも同じWebKitで動くので名前解決の結果は同じ。ただし証明書のプロファイル導入はSafariで行う |
| Windowsのcurlで、証明書の失効確認がエラーになる | PCでの動作確認だけの問題。`--ssl-no-revoke` を付けて確認した |
| `/setup` へのHEADリクエストには404を返す | PoCでは影響なし。本番の実装ではGETとHEADの両方に応答する |

## 本番に向けた推奨事項

### `.local` を使い続けてよいか

**使い続けてよい。** Windows 11の標準機能だけで、iPhoneから名前で届いた。ただし次の条件がそろっている必要があり、会場のネットワークでは確認できていない。

- iPhoneとPCが同じネットワークセグメントにある。
- アクセスポイントが、端末どうしの通信を遮断していない（クライアント分離が無い）。
- アクセスポイントが、マルチキャスト（mDNSが使うUDP 5353）を通す。
- PCのファイアウォールが、mDNSの受信（既定で許可）と、Node.jsのTCP 8000／8443の受信を許可している。

### 予備としてIPアドレスでもつなげるようにする

- サーバ証明書の宛先に、本番PCのIPアドレスも入れて発行する。そうすれば、`.local` が使えないときも `https://<IP>:8443/phone` で警告なしに開ける。
  - DHCPでIPアドレスが変わると証明書を作り直す必要がある。可能ならルーターでPCのIPアドレスを固定（予約）する。
- `/phone` を開くためのQRコードは、`.local` 版とIP版の両方を用意しておく。

### PiDogからの接続（未検証）

- Raspberry Pi側が `procyon.local` を引けるかは、今回は確認していない。Raspberry Pi OSは通常、avahiとnss-mdnsが最初から入っている。
- 本番前に、PiDogで `getent hosts procyon.local` と `curl http://procyon.local:8000/` を試すこと。

### 本番前の準備手順（本番用PCで1回だけ行う）

1. `winget install FiloSottile.mkcert` でmkcertを入れる。
2. サーバ証明書を発行する。認証局は初回の実行時に自動で作られる。`-install` は不要。
   ```powershell
   mkcert -cert-file <リポジトリ外>\server.pem -key-file <リポジトリ外>\server-key.pem <PC名>.local localhost 127.0.0.1 ::1 <PCのIP>
   ```
3. サーバを起動し、Windowsのファイアウォールのダイアログで、Node.jsの通信を許可する。
4. iPhoneのSafariで `http://<PC名>.local:8000/setup` を開き、プロファイルをインストールする。続けて「証明書信頼設定」をオンにする。
5. iPhoneで `https://<PC名>.local:8443/phone` を開き、加速度が取れることを確かめる。
6. 会場で同じ確認をもう一度行う（届くか、警告が出ないか、加速度が取れるか）。

### デモ後の後片付け

- **iPhone**：設定 → 一般 → VPNとデバイス管理 → mkcertのプロファイル → 「プロファイルを削除」。
- **PC**：認証局の秘密鍵 `rootCA-key.pem` はこのPCの外へ出さない。不要になったら、次の2つのフォルダを削除する。
  - `mkcert -CAROOT` で表示されるフォルダ
  - サーバ証明書のフォルダ
- 秘密鍵はリポジトリに入れない。念のため、`.gitignore` で `*.pem` と `*-key.pem` を除外している（`poc/local-mdns/.gitignore`）。
