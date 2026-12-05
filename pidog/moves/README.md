# moves/ 動作関数の実装ガイド（引継ぎ資料）

状態ごとにPiDogを動かす「動作関数」を追加するための資料。最初の実装例は
[level0_wag_and_wander.py](level0_wag_and_wander.py)（レベル0：尻尾を振って歩き回る）。
怒り動作（頭・音・LEDも使う例）は [level2_bark_fiercely.py](level2_bark_fiercely.py) が読みやすい。

## 現状と役割分担

- 状態ごとの`run(dog, stop_event)`が対応する動作関数を呼び出す。
- `StateActionRunner`が状態の変化に合わせて動作用スレッドを開始し、旧状態の停止と終了を待ってから新しい動作を始める。
- レベルは「怒り」の度合いを表す（`state_machine/state_machine.md` 参照）。実装済み：

  | レベル | 関数 | 動き | LED |
  |---|---|---|---|
  | 0 | `wag_and_wander` | 尻尾を振って歩き回る | ピンクの呼吸 |
  | 1 | `start_barking` | その場で睨み、3〜5秒おきにうなる／たまに吠える | オレンジ（`#ff8000`）の呼吸 |
  | 2 | `bark_fiercely` | 低く構え、1.5〜2.5秒おきに吠える（数回に1回 `angry`）。音＋頭 → 小さな前のめり の順に分けて動かす | 赤の `bark` |
  | 3 | `rampage` | その場で暴れる。「脚（突進・足踏み・揺さぶりから1つ）」と「頭（吠え or 首振り）＋尾」を交互に動かす。移動はしない | 赤の `boom` |
  | 停止 | `stop_and_sit` | `sit`アクションで座り、脚の動作完了を待つ | — |

- `StopState`は前状態の動作終了を待ってから、`stop_and_sit`でお座りする。
- 共通部（Protocol、`stop_and_settle`、引数検証、`IntervalTimer`、構えの座標）は [_common.py](_common.py)。

## 動作関数の約束事（統合担当と合意済み）

```python
def wag_and_wander(dog: WanderDevice, stop_event: Event, *, ...) -> None:
```

1. **`stop_event` がセットされるまでブロックして動き続ける。** 統合側は別スレッドで起動し、
   状態が変わったら `stop_event.set()` → `join()` する。
   動作は小分けにして積み、`stop_event.wait(間隔)` で頻繁に停止フラグを確認する。
2. **戻る前に必ず動作を止め、脚が静止するまで待つ。** `try/finally` で、例外のときも止める。
   詳しくは下の「落とし穴1」を参照。
3. **姿勢を元に戻すのは、次に動かす側の責任。** 各動作は最初に自分で必要な姿勢（`stand` など）をとる。
   LEDも同じで、各動作は開始時に自分のLEDモードを設定し、終了時には戻さない。
4. **SunFounderの `pidog` は import しない。** 使うメソッドだけを `Protocol` で宣言して型を付ける。
   開発PCにはライブラリがないため、こうしないとテストできない。また、ローカルの `pidog/` ディレクトリとパッケージ名が衝突する。
5. **引数は入口で検証して `ValueError` を出す。** 乱数は `rng: random.Random | None` で受け取り、テストで再現できるようにする。
   時刻で間隔を決める動作（吠えなど）は `clock`（既定 `time.monotonic`）も受け取り、`_common.IntervalTimer` を使う。

## SunFounder APIの要点

本体は `pidog-sample/pidog/pidog.py`（読み取り専用の参照コピー）。

- 脚・頭・尾は**それぞれ別スレッドで、動作待ちのリスト（バッファ）を処理する**。部位が違えば並行して動く。
- `do_action(name, step_count, speed)` はバッファに追加するだけで、ブロックしない（`immediately=False` と同じ）。
  - 脚：`stand` `sit` `lie` `lie_with_hands_out` `forward` `backward` `turn_left` `turn_right` `trot` `stretch` `push_up` `doze_off` `half_sit`
  - 頭：`nod_lethargy` `shake_head` `tilting_head_left` `tilting_head_right` `tilting_head` `head_bark` `head_up_down`
  - 尾：`wag_tail`
  - 正確な一覧と、各動作がどの部位用かは `pidog-sample/pidog/actions_dictionary.py` を確認する。
- `is_legs_done()` と `is_tail_done()` はバッファが空かどうかを返す（ブロックしない）。空になったら次を積む、という形で継続動作を作れる。
- `legs_move / head_move / tail_move(..., immediately=True)` は、そのバッファを空にしてから追加する。
- `speak(name, volume)` は効果音（`4_response.py` の `speak('angry')` など）。`rgb_strip.set_mode(...)` はLED。
  - LEDの色名は `rgb_strip.COLORS` の9色（white black red yellow green blue cyan magenta pink）だけ。
    それ以外（`orange` など）は `ValueError` になるので `"#ff8000"` のように16進で指定する（実機で発生）。
    テストの `FakeLed` も同じ検証をする。
  - 再生自体は別スレッドだが、**呼ぶたびに `sudo killall pulseaudio` を同期実行する**ので少し時間がかかる。
    吠えの間隔を短くしすぎると、ループの反応が遅れないか実機で確認する。
  - 停止後も、再生中の音は最後まで鳴る（短い音なので許容している）。
  - 音の名前は `pidog-sample/sounds/` のファイル名（`single_bark_1` `growl_1` `angry` など）。
- `legs_angle_calculation(coords)` は脚先の座標 `[前後, 高さ]`×4（左前・右前・左後・右後）を脚の角度に変換する。
  `preset_actions` の構えなどを、ブロックせずに積み直すときに使う。
- `pidog-sample/pidog/preset_actions.py` の関数（`bark_action`、`howling`、`push_up` など）は、内部で
  `wait_all_done()` や `sleep()` を使うので**ブロックする**。呼んでいる間は `stop_event` に反応できないため、短いものだけ使うか、中身を参考に小分けにして積み直す。

## 落とし穴

1. **脚のフレームが捨てられる競合（実機で発生し、修正済み）。**
   脚スレッドは「先頭をコピー → 移動 → 先頭をpop」の順で処理するが、`body_stop()` は移動中のフレームを待たずに戻る。
   そのため、止めた直後に積んだ脚のフレームは、移動中だったフレームのpopで捨てられる。
   実際に、Ctrl+C の後に `close()` の伏せが実行されなかった。
   → 停止時は `body_stop()` だけで済ませず、`_common.py` の `stop_and_settle()` を使う。
   これは、現在角度のフレームを1つ積んで脚のバッファが空になるまで待つ処理。
   頭と尾のスレッドはpopしてから移動するので、この問題は起きない。
2. **`Pidog()` の初期姿勢は伏せ。** いきなり `forward` を積むと動きが崩れるので、まず `stand` を積む。
3. **実機ではPython 3.10以上が必要**（`X | None` の型ヒントを使っているため）。実行は `sudo python3`。
4. **多数のサーボを一度に速く大きく動かすと、電圧降下でシャットダウンする（実機で発生、レベル2・3で対策済み）。**
   脚8本を speed 85 で大きく動かし、同時に頭も動かして音も鳴らしたところ、Raspberry Pi ごと落ちた。
   → 脚と頭を同じタイミングで動かさない（片方が `is_*_done()` になってから次を積む）、
   脚は speed 60 前後に抑える、動きの幅を小さくする、動作の間隔を空ける。
   バッテリー残量が少ないと起きやすいので、実機確認は充電してから行う。
   レベル3は、脚の番と頭・尾の番を交互にし、すべての部位が止まってから次を積むことで同時に動かないようにしている。
   控えめな前のめりは `_common.MILD_LUNGE_COORDS`（`LUNGE_COORDS` は使わない）。

## 新しい動作を追加する手順

1. 参考にするサンプルを探す：[docs/pidog-capabilities.md](../../docs/pidog-capabilities.md) で対応するデモを探す
   （`.agents/skills/pidog-official-examples/` のスキルも使える）。例えば怒りの表現なら `4_response.py`（`speak('angry')`、`bark_action`）や `3_patrol.py` の `bark`。
2. `moves/levelN_<動作名>.py` に関数を作り、[`__init__.py`](__init__.py) から再エクスポートする。
3. [test_moves.py](../test/test_moves.py) にテストを追加する。実機は使わない。
   - `FakeDog`：`do_action` の呼び出しを記録し、`is_*_done` は用意した値の列を返す。停止フラグは呼び出し回数でセットする（スレッドを使わず、結果が毎回同じになる）。
   - `FakeAngryDog`＋`LoopingStopEvent`＋`FakeClock`：怒り動作用。`wait()` のたびに偽の時計を1秒進め、指定回数で止まる。
   - `SimulatedLegsDog`：SunFounderの脚スレッドの処理順を再現したもの。停止後の競合が起きないことの確認に使う。
   - スレッドで止まるか（`BusyDog`）と、停止直後の伏せが実行されるか（`SimulatedLegsDog`）は `ALL_MOVES` に追加すれば全動作で確認される。
   - 最低限、次を確認する：積む順番と引数、停止フラグで止まること、停止・例外の両方で必ず止まること、不正な引数を弾くこと。
4. テストを実行する（`pidog/` で）：`uv run python -m unittest discover -s test -t . -p "test_*.py"`
   （`uv` がない環境では `python -B -m unittest discover -s test -t . -p "test_*.py"`）。
5. 実機で確認する（下記）。速度や歩数の既定値は実機で決める。
6. [pidog/README.md](../README.md) の `moves/` の項目に1行追記する。

## 実機確認の手順

自動テストは偽の犬を使うので、実機での動き（転ばないか、速度、止まり方）は人が見て確認する。
レベル0〜3は確認用スクリプト [`test/try_level0.py`〜`try_level3.py`](../test/try_level0.py) を用意してある。
Raspberry Pi の `pidog/` で `sudo python3 -m test.try_level2 10`（引数は秒数）のように実行する。
最初は脚を浮かせた状態で、その次に床で確認する。速度などを変えて試すときは、スクリプト内の `MOVE_KWARGS` に引数を入れる。

新しい動作を足したときは、同じ形で `pidog/try_<動作名>.py` を作る（`test_` で始まらない名前にして、自動テストの対象外にする）。
中身は次のとおり：

```python
import sys, time
from threading import Event, Thread
from pidog import Pidog
from moves import wag_and_wander  # 確認したい関数に置き換える

seconds = float(sys.argv[1]) if len(sys.argv) > 1 else 20.0
dog = Pidog()
stop_event = Event()
thread = Thread(target=wag_and_wander, args=(dog, stop_event), daemon=True)
try:
    thread.start()
    thread.join(timeout=seconds)          # 指定秒数か Ctrl+C で止める
except KeyboardInterrupt:
    pass
finally:
    started = time.monotonic()
    stop_event.set()
    thread.join()
    print(f"stopped in {time.monotonic() - started:.2f}s")
    dog.close()                           # 伏せて終了。伏せなければ落とし穴1を疑う
```

確認すること：
- 止めたときに、`stopped in` の時間が短いこと（1フレーム分程度）
- Ctrl+C の後に伏せの姿勢に戻ること
- 例外が出ないこと
