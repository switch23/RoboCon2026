# 非活動イベントに応じた怒り状態

活動検知側は、活動状態が変化したときに`ActiveEvent`を積み、
アイドリングが続く間は1秒ごとに`IdlingEvent`を積みます。
1秒間隔の計時とイベント生成は`ActivityEventProducer`が担当し、
`PollingLoop`がキューを監視し、イベントを取り出して`StateMachine.handle_event(event)`に渡します。
状態マシンはキューを直接監視せず、現在状態とイベントだけを使って遷移します。

```mermaid
stateDiagram-v2
    [*] --> StopState: 開始
    StopState --> Level0State: StopEvent（復帰タッチ）
    Level0State --> Level1State: IdlingEvent（n0回）
    Level1State --> Level2State: IdlingEvent（n1回）
    Level2State --> Level3State: IdlingEvent（n2回）
    Level3State --> Level3State: IdlingEvent
    Level1State --> Level0State: ActiveEvent
    Level2State --> Level0State: ActiveEvent
    Level3State --> Level0State: ActiveEvent
    Level0State --> StopState: StopEvent
    Level1State --> StopState: StopEvent
    Level2State --> StopState: StopEvent
    Level3State --> StopState: StopEvent
    StopState --> Level0State: 再度StopEvent
```

初期状態はLevel0とは別の`StopState`です。`StopEvent`で停止状態とLevel0Stateを切り替えます。
Level0〜3の各状態は怒りレベルを示す`level`を公開します。現在の状態で受け取った`IdlingEvent`が
レベルごとの必要数（n0・n1・n2。`StateMachine(idling_events_to_advance=...)`で指定、既定は各1回、
実機では環境変数`PIDOG_IDLING_EVENTS_LEVEL0`〜`2`で既定5回）に達すると1段階上がり、Level3で止まります。
カウンタは遷移・`ActiveEvent`・`StopEvent`で0に戻ります。`ActiveEvent`でLevel0に戻ります。
`StopEvent`は通常状態から`StopState`へ遷移します。停止中に再度`StopEvent`を受け取ると
Level0Stateへ復帰します。停止中の`ActiveEvent`と`IdlingEvent`では状態を維持します。
イベントの発生時刻として`time.monotonic()`基準の値が記録されますが、
状態マシンは時間を判定せず（数えるのはイベントの回数だけ）、その時刻も遷移に使いません。

`ActivityEventProducer.observe(is_active, timestamp=None)`は、APIポーラーが取得した活動状態を定期的に受け取ります。
同じ状態の応答ではイベントを重複して積まず、活動中への変化時だけ`ActiveEvent`を積みます。
アイドリングへの変化後は1秒間待ち、その後アイドリングが続いている間、1秒ごとに`IdlingEvent`を積みます。
APIが`null`を返した場合は状態マシンの状態を維持し、アイドリング計時だけをリセットします。
`TouchStopEventProducer`は頭部のデュアルタッチ入力を監視し、タッチ開始時に`StopEvent`を一度積みます。
タッチ解除後の次のタッチで再度イベントを積みます。

各状態の`run(dog, stop_event)`が対応する`moves/`の動作を呼び出します。
`StateActionRunner`は状態変更時に前の動作へ停止を通知して終了を待ち、新しい状態の動作を開始します。
`StopState`では`stop_and_sit`を実行し、着座動作が完了するまで待機します。
着座動作は公式サンプル[`1_wake_up.py`](../../pidog-sample/examples/1_wake_up.py)の
`do_action("sit", speed=25)`を参考にしています。