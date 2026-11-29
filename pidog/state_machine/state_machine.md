# 非活動イベントに応じた怒り状態

活動検知側は、活動状態が変化したときに`ActiveEvent`を積み、
アイドリングが続く間は5秒ごとに`IdlingEvent`を積みます。
5秒間隔の計時とイベント生成は`ActivityEventProducer`が担当し、
`PollingLoop`がキューを監視し、イベントを取り出して`StateMachine.handle_event(event)`に渡します。
状態マシンはキューを直接監視せず、現在状態とイベントだけを使って遷移します。

```mermaid
stateDiagram-v2
    [*] --> StopState: 開始
    StopState --> Level0State: StopEvent（復帰タッチ）
    Level0State --> Level1State: IdlingEvent
    Level1State --> Level2State: IdlingEvent
    Level2State --> Level3State: IdlingEvent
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
Level0〜3の各状態は怒りレベルを示す`level`を公開します。`IdlingEvent`ごとに
1段階上がり、Level3で止まります。`ActiveEvent`でLevel0に戻ります。
`StopEvent`は通常状態から`StopState`へ遷移します。停止中に再度`StopEvent`を受け取ると
Level0Stateへ復帰します。停止中の`ActiveEvent`と`IdlingEvent`では状態を維持します。
イベントの発生時刻として`time.monotonic()`基準の値が記録されますが、
状態マシンは時間を判定せず、その時刻も遷移に使いません。

`ActivityEventProducer.observe(is_active, timestamp=None)`は、活動検知結果を定期的に受け取ります。
活動中は状態変化時だけ`ActiveEvent`を積み、アイドリング中は5秒ごとに`IdlingEvent`を積みます。
`TouchStopEventProducer`は頭部のデュアルタッチ入力を監視し、タッチ開始時に`StopEvent`を一度積みます。
タッチ解除後の次のタッチで再度イベントを積みます。

状態遷移だけではPiDogの動作は実行されません。動作を接続する際は、公式サンプル
[`4_response.py`](../../pidog-sample/examples/4_response.py) にある怒りの音声
`Pidog.speak('angry')` や `bark_action` が参考になります。