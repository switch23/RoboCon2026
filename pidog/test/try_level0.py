"""実機確認用：レベル0の動作 ``wag_and_wander``（尻尾を振って歩き回る）を試す。

Raspberry Pi の pidog/ で実行する（最初は脚を浮かせて、次に床で）::

    sudo python3 -m test.try_level0 10

引数は動かす秒数（省略時は20秒）。Ctrl+C でも止まる。止めたら伏せて終了する。
速度などを試すときは ``MOVE_KWARGS`` に引数を入れる。
"""

import sys
import time
from threading import Event, Thread

from pidog import Pidog

from moves import wag_and_wander

# 例：MOVE_KWARGS = dict(forward_steps=2, walk_speed=98)
MOVE_KWARGS: dict = {}

seconds = float(sys.argv[1]) if len(sys.argv) > 1 else 20.0
dog = Pidog()
stop_event = Event()
thread = Thread(target=wag_and_wander, args=(dog, stop_event), kwargs=MOVE_KWARGS, daemon=True)
try:
    thread.start()
    thread.join(timeout=seconds)  # 指定秒数か Ctrl+C で止める
except KeyboardInterrupt:
    pass
finally:
    started = time.monotonic()
    stop_event.set()
    thread.join()
    print(f"stopped in {time.monotonic() - started:.2f}s")
    dog.close()  # 伏せて終了。伏せなければ README の落とし穴1を疑う
