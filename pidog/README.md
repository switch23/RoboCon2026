# PiDog control

実機 PiDog（SunFounder製）向けのポーリング式センサー監視と出力インターフェースです。
強化学習でシミュレーション学習を行うコードは [pidog_rl/](../pidog_rl) に分離しています。

## 構成

- `main.py`: PiDogのタッチセンサー、イベントキュー、状態マシンの初期化
- `polling.py`: イベントキューを待ち受け、取得したイベントを状態マシンへ渡す機構
- `state_machine/`: イベントに応じた状態遷移と、状態ごとの動作スレッド管理
- `event_queue/`: 活動・アイドリング・頭部タッチのイベントを生成し、スレッドセーフなキューで受け渡す機構
- `event_queue/api_event_poller.py`: イベントAPIをGETし、応答をイベントに変換してキューへ追加する処理
- `sensor/`: 距離、タッチ、IMU、音方向の入力アダプター
- `servo/`: 脚、頭、尾の出力アダプター
- `moves/`: 状態ごとに呼び出す、複数の部位にまたがる動作（行動層）。
  例：`wag_and_wander(dog, stop_event)`（レベル0：尻尾を振って歩き回る）、
  `start_barking`（レベル1：その場でうなり、たまに吠える）、`bark_fiercely`（レベル2：構えてしっかり吠える）、
  `rampage`（レベル3：その場で暴れる）。各動作は開始時にLEDも設定する。
  停止状態は`stop_and_sit`でお座りする。別スレッドで起動し、`stop_event.set()`で止めて`join()`する。

センサーアダプターは読み取りだけを担当し、動作判断やサーボ指令は行いません。
`PollingLoop`はセンサーを直接読み取らず、キューから取り出したイベントを状態マシンへ通知します。
起動時の状態は`StopState`です。頭部タッチでLevel0へ復帰し、通常状態で再度タッチすると停止します。
カメラIFは現時点では実装していません。カメラは`Pidog`本体のセンサーAPIではなく、
別ライブラリの`vilib`で起動・終了や検出設定を管理するためです。また、画像フレームを返すのか、
顔や色などの検出結果を返すのかは用途によって異なります。利用する機能と返却データを決めてから
入力IFを設計するための範囲上の判断であり、カメラ対応ができないという意味ではありません。
IMU値はSunFounderライブラリの`accData`と`gyroData`をそのまま返し、校正や単位変換は行いません。
音方向は未検知時に`-1`を返します。

## 開発環境とテスト（実機不要）

このプロジェクトはuvでPython 3.11を管理します。`pidog`ディレクトリで一度だけ環境を同期します。

```powershell
uv python install 3.11
uv sync
```

ハードウェア依存パッケージは開発環境に入れず、イベント処理やポーリング制御はモックを使ってテストします。

```powershell
uv run python -m unittest discover -s test -t . -p "test_*.py"
```

## 実機での実行

SunFounderの`pidog`ライブラリとそのハードウェア依存関係をセットアップしたRaspberry Pi上で、
このディレクトリに移動して実行します。

`start.sh` で起動します。`git pull`、サーバへの接続確認、`sudo` への環境変数の受け渡しをまとめて行います。

```bash
cd pidog
cp pidog.env.example pidog.env     # 初回だけ。pidog.env に接続先を書く（Git管理外）
./start.sh                         # 実行権限が無いときは bash start.sh
```

- 接続先は、`pidog.env` の `PIDOG_EVENT_API_BASE_URL` に書きます。例：`http://<PC名>.local:8000`、`.local` が引けないときは `http://<PCのIPアドレス>:8000`。
  - 既定値は持ちません（PC名をリポジトリに書かないため）。未指定だとエラーで止まります。
  - 引数でも指定できます（`./start.sh http://<PC名>.local:8000`）。優先順位は、引数、呼び出し時の環境変数、`pidog.env` の順です。
- 起動前に `GET /event` が届くか確認し、届かなければ原因（名前が引けない、接続できない、HTTPエラー）を表示して止まります。
- オプション：`--no-pull`（`git pull` しない）、`--skip-check`（接続確認しない）、`--dry-run`（`git pull` と起動をせず、接続確認と起動コマンドの表示だけ行う）。
- `git pull` に失敗したときは警告を出し、手元のコードで続けます。

手で起動するときは、`sudo` が環境変数を引き継がないため、コマンドへ直接指定します。`export` した値は渡りません（`sudo -E` は、`sudo` の設定によっては拒否されることがあります）。

```bash
sudo PIDOG_EVENT_API_BASE_URL=http://<PC名>.local:8000 python3 main.py
```

ローカルのディレクトリ名とSunFounderライブラリのPythonパッケージ名がどちらも`pidog`のため、
このディレクトリはPythonパッケージ化せず、`main.py`を直接起動する構成にしています。
実機実行時は、SunFounderの`pidog`とGPIO/I2C等の依存関係を利用できるPython環境を使ってください。
活動状態は環境変数`PIDOG_EVENT_API_BASE_URL`の`/event`へ1秒ごとにGETして取得します。
本番は`http://procyon.local:8000`を指定します。未設定時は警告を出して`http://localhost:8000`を使いますが、
PiDogからはPCに届きません。Idleが続いたときに次のレベルへ上がるまでの長さは、環境変数
`PIDOG_IDLING_EVENTS_LEVEL0`／`_LEVEL1`／`_LEVEL2`（Level0→1、1→2、2→3。`IdlingEvent`の数で、
1秒ごとに積まれるので秒数と同じ。既定は各5、1以上の整数以外は起動時にエラー）でレベルごとに変えられます。
旧`PIDOG_IDLING_INTERVAL_SECONDS`は廃止しました（設定が残っていると起動時に警告を出します）。200レスポンスは
`{"event": 0}`（アイドリング）、`{"event": 1}`（活動中）、`{"event": null}`（状態不明）の形式を想定しています。
同じ状態が続く場合にイベントを毎回積むことはありません。アイドリングに変化した時点から1秒経過するごとに`IdlingEvent`を積み、状態マシンがレベルごとの必要数を数えて次のレベルへ進めます。
活動中への変化時のみ`ActiveEvent`を積みます。`null`受信時は状態とレベルを維持したまま、アイドリング計時だけをリセットします。

## 状態マシンの実機サブシステムテスト

Raspberry Pi上で次を実行すると、頭部タッチで初期停止状態から復帰し、
以降は約10秒ごとに`IdlingEvent`を積んでLevel0〜3の動作を確認できます。
頭部をタッチすると停止し、停止中にもう一度タッチするとLevel0へ復帰します。

```bash
sudo python3 -m test.try_state_machine_subsystem
```

Level0は歩行し、Level3はその場で脚・頭・尾を動かします。動作範囲を確保し、
周囲の人や物に当たらない場所で実施してください。Ctrl+Cで終了します。

## 出力IFの使用例

動作ロジックからサーボを直接操作する代わりに、個別の出力アダプターを使います。

```python
from servo import HeadServo, LegsServo, TailServo

head = HeadServo(dog)
legs = LegsServo(dog)
tail = TailServo(dog)

head.move(yaw=0, roll=0, pitch=0, speed=50)
tail.move([0], speed=50)
```

`LegsServo.move()`には8個の角度からなるフレーム列を渡します。
複数部位にまたがる名前付き動作は、個別のサーボIFではなく行動層から呼び出します。

## テスト

ハードウェアなしでイベントキューと状態マシンへの通知を確認できます。

```bash
python3 -B -m unittest discover -s test -t . -p "test_*.py"
```
