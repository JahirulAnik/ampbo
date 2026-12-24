# Going public: Ampbo site + Claude connector

**Where it stands:** the website is online since 2026-12-23 at https://ampbo.vercel.app, and the connector at
`https://ampbo.vercel.app/mcp` (step 2 is done). Next: the listing in Claude’s directory (step 4).

The steps marked **you** need your own accounts, so only you can do them.

## 1. Fill in the legal notice (you, required for a public website)

A public website run from Germany needs a legal notice (Impressum). The About page makes it from `src/site.ts`:
`name`, `address`, `email` and `website`. As long as `name` or `email` is empty, the website shows no legal notice.

## 2. Publish the site and the connector on Vercel (done on 2026-12-23)

Vercel’s free **Hobby** plan is meant for personal, non-commercial projects, which Ampbo is. It hosts the
website **and** the connector together, works with your GitHub repository, and updates the site by
itself every time you push.

1. Go to https://vercel.com and choose **Sign Up → Continue with GitHub** (Hobby plan).
2. Click **Add New… → Project**, find the `ampbo` repository and click **Import**. (If it is not listed,
   click **Adjust GitHub App Permissions** and allow access to that repository.)
3. Project name: `ampbo` (your address becomes `https://ampbo.vercel.app` if the name is free). This project
   started under the name Diodebench. Its old address `https://diodebench.vercel.app` still belongs to it and sends
   people to the new one (`OLD_HOSTS` in `scripts/build-vercel.mjs`).
   Leave every other setting as it is: `vercel.json` in the repository already tells Vercel how to build.
4. Click **Deploy** and wait about two minutes.
5. Check: open `https://ampbo.vercel.app` (the site) and `https://ampbo.vercel.app/#/about/claude`
   (it shows the connector address `https://ampbo.vercel.app/mcp`).

## 3. Use it in Claude (anyone)

Claude → **Settings → Connectors** (web: https://claude.ai/customize/connectors) → **+ Add → Add custom connector**
→ name **Ampbo**, address `https://ampbo.vercel.app/mcp`, sign-in method **No sign-in** → **Add**.
Works on every Claude plan (Free accounts can add one custom connector).

The connector sends its logo with every connection (the `icons` field of the MCP standard). Claude’s documents
don’t say whether Claude shows that logo for custom connectors; a listed connector (step 4) always shows the logo
you upload.

## 4. List it in Claude’s Connectors Directory (you, optional, needs a paid Claude plan)

Then everyone can find Ampbo inside Claude, with its logo, without typing an address.

1. Go to https://claude.ai/directory/manage → **Submit new** → **MCP connector**.
2. Fill in the steps with the text below. Anthropic scans it and usually approves it as a **Community**
   connector; then press **Publish**. Review time is not fixed.

### Ready-to-paste answers

* **Server URL:** `https://ampbo.vercel.app/mcp` (Streamable HTTP, no authentication)
* **Server name:** Ampbo
* **One-liner (max 200):** Design Arduino, ESP32 and Raspberry Pi Pico circuits with Claude, test them in a simulator, and open the finished project in Ampbo.
* **Description (max 2,000):**
  Ampbo is a free, browser-based place to learn electronics. With this connector Claude can build
  complete beginner-friendly projects for you: it looks up the board’s pins and the available parts (LEDs,
  resistors, buttons, sensors, displays, motors and ready-made modules), wires them, writes the Arduino code,
  and runs the project in the Ampbo simulator for a few seconds. The simulator reports what happened
  (which LEDs blinked, voltages, currents, serial output) and any problems, such as a missing resistor or a
  pin pushed past its limit, so Claude can fix the design before you see it. You get a link that opens the
  finished project in Ampbo, where you can see it in 2D and 3D, put it on a breadboard, press Run and
  change it. You can also paste an Ampbo share link into Claude to have your own project checked and
  explained. Supports Arduino Uno, Nano, Mega, Leonardo and Uno R4, ESP32, ESP8266, Raspberry Pi Pico,
  STM32 Blue Pill and more. No account needed; nothing is stored.
* **Categories:** Education; Developer tools (pick the closest ones offered)
* **Documentation URL:** `https://ampbo.vercel.app/#/about/claude`
* **Privacy policy URL:** `https://ampbo.vercel.app/#/about/privacy`
* **Support contact:** your email address (the one in `src/site.ts`)
* **Icon:** upload `public/logo-512.png` (512 × 512 PNG)
* **Use cases:**
  1. “Build me a traffic light with three LEDs on an Arduino Uno.” → a tested project with a link.
  2. “Here is my Ampbo link: why doesn’t my LED light up?” → Claude checks the project in the simulator and explains the fix.
  3. “Make a night light that turns on when it gets dark, on a Raspberry Pi Pico, on a breadboard.”
* **Authentication:** none (the connector reads only what Claude sends it and changes nothing).
* **Data handling:** no user data is stored; requests are processed and discarded; the content of requests is
  not logged. Hosting: Vercel (see the privacy policy).
* **Tools:** six read-only tools, each with a title and `readOnlyHint: true`: `list_boards`, `get_board`,
  `list_parts`, `build_project`, `check_project`, `list_examples`.
