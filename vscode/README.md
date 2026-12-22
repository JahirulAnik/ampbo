# Diodebench for VS Code

Build a circuit, write its code and run it, right beside your chat with Claude or ChatGPT.

A `.diodebench` file opens as the Diodebench Workbench: the board, the parts and the wires, in 2D and 3D, with a simulator that runs your Arduino code. When Claude or ChatGPT changes the file, you see the new circuit at once.

## Start

1. Open the folder where you keep your projects (**File > Open Folder**).
2. Press **F1**, type **Diodebench: New Project** and choose a blank project or an example. Or click a `.diodebench` file you have.
3. Press **💬 Claude** or **ChatGPT** in the bar of the Workbench.
4. Say what you want, for example: *Add a buzzer that beeps when the light turns red.*
5. Press **▶ Run**.

Not what you wanted? Press **Undo**.

## Your own Claude or ChatGPT account

The chats are the official extensions, and you log in to them with your own account. Diodebench needs no API key, and never sees your login or your chat.

- Claude: the extension **Claude Code** by Anthropic. Choose *Claude.ai subscription* when it asks how to sign in.
- ChatGPT: the extension **Codex** by OpenAI.

The first time, Diodebench asks if it may add a small guide for them. It is a folder called `diodebench` in `.claude/skills` and `.agents/skills` in your user folder. It tells them the parts, the pins of each board and how to test a project. To remove it, press **F1** and choose **Diodebench: Remove the Guide for Claude and ChatGPT**.

## Good to know

- Your project is one file on your computer. It saves itself a moment after each change (you can switch that off in the settings, under *Diodebench*).
- Mistakes in the circuit or the code are in the **Problems** list, with their line. Claude sees them too.
- The **</>** button above the Workbench shows the file as text, and the circuit button brings the Workbench back.
- The same file opens on the Diodebench website, and the other way round.
- The simulator runs Arduino code. It does not run Python, WiFi or Bluetooth.

Diodebench is free to use. All rights reserved, see LICENSE. It is an independent project, not made or endorsed by Anthropic, OpenAI, Microsoft or Arduino.
