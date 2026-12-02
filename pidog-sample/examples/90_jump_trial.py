#!/usr/bin/env python3
from pidog import Pidog
from time import sleep
from pidog.preset_actions import pant
from pidog.preset_actions import body_twisting

my_dog = Pidog(head_init_angles=[0, 0, -30])
sleep(1)

def my_action():
    # Jump

    # 伏せの状態
    initial_leg_angles =     [ 45, -45, -45,  45,  45, -45, -45,  45]

    # つま先立ち状態
    before_jump_leg_angles = [ 45, -35, -45,  35,  45, -35, -45,  35]

    # ジャンプのために伸ばした状態
    do_jump_leg_angles =     [ 45,  30, -45, -30,  45,  30, -45, -30]
    #do_jump_leg_angles =     [ 90,  30, -90, -30,  90,  30, -90, -30]
    #do_jump_leg_angles =     [ 90,  20, -90, -20,  90,  20, -90, -20]
    #do_jump_leg_angles =     [ 45,  20, -45, -20,  45,  20, -45, -20]
    #do_jump_leg_angles =     [ 45,   0, -45,   0,  45,   0, -45,   0]

    my_dog.head_move([[0, 0, 0]], immediately=True, speed=50)
    my_dog.legs_move([before_jump_leg_angles], immediately=True, speed=50)
    my_dog.wait_all_done()
    sleep(1)

    for _ in range(1):
        my_dog.legs_move([do_jump_leg_angles, before_jump_leg_angles], immediately=True, speed=100)
        my_dog.wait_all_done()
        sleep(0.2)

    sleep(5)
    my_dog.legs_move([initial_leg_angles], immediately=True, speed=50)
    my_dog.wait_all_done()
    while True:
        sleep(1)

if __name__ == "__main__":
    try:
        my_action()
    except KeyboardInterrupt:
        pass
    except Exception as e:
        print(f"\033[31mERROR: {e}\033[m")
    finally:
        my_dog.close()