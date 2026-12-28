# ============================================================
# CircuitScope — Xbox 360 POST code reader for the Raspberry Pi Pico (MicroPython)
# Use it with https://circuitscope.co.uk/tools/uart/x360 (Chrome or Edge on a computer).
#
# 1. Install MicroPython on the Pico (https://micropython.org/download/RPI_PICO/), then copy this file to it as main.py
#    (Thonny: File > Save as > Raspberry Pi Pico > main.py).
# 2. Wiring — the Xbox 360's POST lines are 1.2 V (original "Phat") or 1.8 V (Slim), too low for the Pico to read
#    directly, so go through a level shifter (8 channels):
#       Pico GP2 <- POST_OUT0 (bit 7)  test point FT6U8
#       Pico GP3 <- POST_OUT1 (bit 6)  FT6U2
#       Pico GP4 <- POST_OUT2 (bit 5)  FT6U3
#       Pico GP5 <- POST_OUT3 (bit 4)  FT6U4
#       Pico GP6 <- POST_OUT4 (bit 3)  FT6U5
#       Pico GP7 <- POST_OUT5 (bit 2)  FT6U6
#       Pico GP8 <- POST_OUT6 (bit 1)  FT6U7
#       Pico GP9 <- POST_OUT7 (bit 0)  FT6U1
#       Pico GND -- console ground
#    Pin names and voltages: free60, https://free60.org/POST/
# 3. If your level shifter inverts the signals (single-transistor shifters do), set INVERT = True below —
#    or tick "Invert bits" on the web page instead.
#
# It prints "POST 3A" each time the code changes. Our own code — free to use, change and share.
# ============================================================
from machine import Pin
import time

INVERT = False
PINS = [Pin(n, Pin.IN, Pin.PULL_DOWN) for n in range(2, 10)]   # GP2 = POST_OUT0 = bit 7 … GP9 = POST_OUT7 = bit 0

def read():
    v = 0
    for p in PINS:
        v = (v << 1) | p.value()
    return (v ^ 0xFF) if INVERT else v

print("CircuitScope Xbox 360 POST reader ready")
last = -1
stable = -1
count = 0
while True:
    v = read()
    if v == stable:
        count += 1
    else:
        stable = v
        count = 0
    if count == 3 and v != last:   # the same value three reads in a row, so we don't catch it mid-change
        last = v
        print("POST %02X" % v)
    time.sleep_us(50)
