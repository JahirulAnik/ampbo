# CircuitNest PC link: a program on your PC that talks to your board in CircuitNest,
# just like a program talks to a real board on a USB cable.
#
#   Board -> PC: everything the sketch prints with Serial.print() / Serial.println()
#   PC -> board: everything this program sends arrives in Serial.read() / Serial.readStringUntil('\n')
#
# How to use it:
#   1. Install Python 3 (python.org), then in a terminal:   pip install websockets
#   2. Start this program:                                   python circuitnest_pc_link.py
#   3. In CircuitNest press "PC link", then Connect, then Run.
#
# This file is your connector: change on_line() and the loop in talk_to_board() for your own project.

import asyncio

import websockets  # pip install websockets

ADDRESS = "localhost"
PORT = 8765  # CircuitNest connects to ws://localhost:8765


def on_line(line: str) -> None:
    """Called for every line the board prints."""
    print("board:", line.rstrip("\n"))


async def talk_to_board(send) -> None:
    """Your code: send text to the board. End each message with \\n, so the sketch can read whole lines."""
    count = 0
    while True:
        count += 1
        await send(f"Hello from my PC {count}\n")
        await asyncio.sleep(2)


async def board(ws) -> None:
    print("CircuitNest board connected")

    async def listen() -> None:
        try:
            async for message in ws:
                on_line(message if isinstance(message, str) else message.decode("utf-8", "replace"))
        except websockets.ConnectionClosed:
            pass

    listener = asyncio.create_task(listen())
    try:
        await talk_to_board(ws.send)
    except websockets.ConnectionClosed:
        pass
    finally:
        listener.cancel()
        print("CircuitNest board disconnected")


async def main() -> None:
    async with websockets.serve(board, ADDRESS, PORT):
        print(f"Waiting for CircuitNest on ws://{ADDRESS}:{PORT} ... (Ctrl+C stops)")
        await asyncio.Future()  # run until stopped


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
