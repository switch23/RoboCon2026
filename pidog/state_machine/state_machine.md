# 非活動イベントに応じた怒り状態

活動検知側は、活動状態が変化したときに`ActiveEvent`を積み、
アイドリングが続く間は5秒ごとに`IdlingEvent`を積みます。
5秒間隔の計時とイベント生成は`ActivityEventProducer`が担当し、
`PollingLoop`がキューを監視し、イベントを取り出して`StateMachine.handle_event(event)`に渡します。
状態マシンはキューを直接監視せず、現在状態とイベントだけを使って遷移します。

```mermaid
stateDiagram-v2
    [*] --> Level0State: 開始
    Level0State --> Level1State: IdlingEvent
    Level1State --> Level2State: IdlingEvent
    Level2State --> Level3State: IdlingEvent
    Level3State --> Level3State: IdlingEvent
    Level1State --> Level0State: ActiveEvent
    Level2State --> Level0State: ActiveEvent
    Level3State --> Level0State: ActiveEvent
```

各状態クラスは怒りレベルを示す`level`を公開します。`IdlingEvent`ごとに
1段階上がり、Level3で止まります。`ActiveEvent`でLevel0に戻ります。
初期状態はLevel0です。イベントの発生時刻として`time.monotonic()`基準の値が記録されますが、
状態マシンは時間を判定せず、その時刻も遷移に使いません。

`ActivityEventProducer.observe(is_active, timestamp=None)`は、活動検知結果を定期的に受け取ります。
活動中は状態変化時だけ`ActiveEvent`を積み、アイドリング中は5秒ごとに`IdlingEvent`を積みます。
実際の人の動きの検知はこのクラスの範囲外で、呼び出し側が行います。

状態遷移だけではPiDogの動作は実行されません。動作を接続する際は、公式サンプル
[`4_response.py`](../../pidog-sample/examples/4_response.py) にある怒りの音声
`Pidog.speak('angry')` や `bark_action` が参考になります。