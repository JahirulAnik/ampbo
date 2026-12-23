import { useEffect, useState } from 'react';
import { SITE, hasLegalNotice } from '../../site';
import { boards } from '../../data';
import thirdParty from '../../thirdParty.json';

/** Address of the Claude connector on this site (the site and the connector are hosted together). */
const connectorUrl = () => `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}mcp`;

/** About, using Diodebench in Claude, credits, licences, privacy notice and (when src/site.ts has it) the legal notice. */
export function About({ section }: { section?: string }) {
  const glbCredits = boards.filter((b) => b.model3d.glb);
  const [copied, setCopied] = useState(false);
  // #/about/privacy, #/about/claude, #/about/imprint open the page at that section
  useEffect(() => {
    if (section) setTimeout(() => document.getElementById(section)?.scrollIntoView({ block: 'start' }), 60);
  }, [section]);
  return (
    <div className="about">
      <section className="panel">
        <h2>About {SITE.name}</h2>
        <p>
          {SITE.name} is a free place to learn electronics: explore real boards in 3D, build circuits, write Arduino code and run it on a virtual board, before you touch
          real hardware. No ads, no tracking.
        </p>
        <h3>Terms of use</h3>
        <ul>
          <li>You may use {SITE.name} free of charge for personal, educational and classroom use.</li>
          <li>Projects, circuits and code you create here are yours. You may use the starter and example code in your own electronics projects, including commercial ones.</li>
          <li>
            {SITE.name} itself (its code, board data, lessons, examples and graphics) is © 2026 its owner, all rights reserved. Please do not copy or republish it
            without permission.
          </li>
        </ul>
        <h3>Third-party material</h3>
        <ul>
          {glbCredits.map((b) => (
            <li key={b.id}>
              {b.model3d.glb!.credit}, from the <a href={b.model3d.glb!.creditUrl}>official design files</a>.
            </li>
          ))}
          <li>
            {SITE.name} is built with {thirdParty.length} open-source libraries, including React and three.js, each under its own licence (
            {[...new Set(thirdParty.map((l) => l.license))].join(', ')}). <a href="./third-party-licenses.txt">Read all licence notices</a>.
          </li>
        </ul>
        <h3>Trademarks</h3>
        <p>
          Arduino® is a trademark of Arduino S.r.l. Raspberry Pi is a trademark of Raspberry Pi Ltd. ESP32 and ESP8266 are products of Espressif Systems; STM32 is a
          trademark of STMicroelectronics. {SITE.name} is not affiliated with or endorsed by any of them.
        </p>
        <h3>Accuracy</h3>
        <p>
          Pin data is checked automatically but has not yet been reviewed against every datasheet; boards marked "Data not yet reviewed" may contain mistakes. The
          simulator is a learning tool: always check a circuit against the datasheets before connecting real power.
        </p>
      </section>

      <section className="panel" id="claude">
        <h2>Use {SITE.name} in Claude</h2>
        <p>
          Add {SITE.name} to Claude, and Claude can build and test electronics projects for you: ask, for example, “build me a traffic light on an Arduino Uno”. Claude
          picks the parts, wires them, writes the code, runs it in the {SITE.name} simulator, fixes any problems, and gives you a link that opens the finished project here.
          It works with your own Claude account, on the free plan too.
        </p>
        <h3>Add it (about one minute)</h3>
        <ol>
          <li>
            In Claude, open <strong>Settings → Connectors</strong> (on the web: <a href="https://claude.ai/customize/connectors">claude.ai/customize/connectors</a>).
          </li>
          <li>
            Click <strong>+ Add</strong>, then <strong>Add custom connector</strong>.
          </li>
          <li>
            Name: <strong>{SITE.name}</strong>. Address: <code className="connector-url">{connectorUrl()}</code>{' '}
            <button
              className="small-btn"
              onClick={() => {
                void navigator.clipboard?.writeText(connectorUrl()).then(() => setCopied(true));
              }}
            >
              {copied ? '✓ Copied' : 'Copy address'}
            </button>
          </li>
          <li>
            Sign-in method: <strong>No sign-in</strong>. Click <strong>Add</strong>.
          </li>
          <li>In a new chat, ask Claude to use {SITE.name}: “Use Diodebench to build a night light with an LDR on an Arduino Uno.”</li>
        </ol>
        <h3>What Claude can do with it</h3>
        <ul>
          <li>Look up the boards (Arduino, ESP32, Raspberry Pi Pico, STM32…), their pins, and every part.</li>
          <li>Build a project from parts, wires and code, test it in the simulator, and give you a link to open it.</li>
          <li>Check a project you share with it: in the Workbench, log in, open the project menu (☰) and choose <strong>Copy share link</strong>, then paste the link in Claude.</li>
          <li>Open any of the example projects.</li>
        </ul>
        <p className="muted small">
          The connector only reads what Claude sends it and answers; it cannot change anything on your computer or in your account. Prefer not to add a connector? Use{' '}
          <strong>🤖 Ask AI</strong> in the Workbench instead: it copies a full description of your project for you to paste into Claude or ChatGPT.
        </p>
      </section>

      <section className="panel" id="privacy">
        <h2>Privacy</h2>
        <ul>
          <li>{SITE.name} sets no cookies and uses no analytics or advertising. You can look at everything and try one project without an account.</li>
          <li>
            Without an account, your project, lesson progress and settings are stored only in your own browser (local storage). They are never sent to us. Clearing your
            browser data deletes them.
          </li>
          <li>
            <strong>If you log in</strong> (with {SITE.emailLogin && 'an email link or with '}GitHub), we store your email address, the name GitHub shares (when you use GitHub), the projects you
            build (board, parts, wires, notes and code) and which lessons you have finished. We use them only to log you in and to give you your projects on any computer. Nobody else can see your projects.
            The login is kept in your browser's local storage, not in a cookie. The data is stored by Supabase, our hosting provider for accounts, on servers in the EU
            (Ireland); see the <a href="https://supabase.com/privacy">Supabase privacy policy</a>.
          </li>
          {SITE.emailLogin && (
            <li>
              <strong>Login emails</strong> are sent for us by Resend, an email service in the USA. It gets your email address and the email with your login link and
              code, and keeps them for about 30 days; see the <a href="https://resend.com/legal/privacy-policy">Resend privacy policy</a>. The emails contain no
              tracking. With GitHub no email is sent.
            </li>
          )}
          <li>
            <strong>A folder on your PC</strong> (Chrome and Edge): if you choose one, {SITE.name} saves your projects there as files and reads the project and code
            files in it. Only that folder, only in your browser; nothing from it is sent anywhere, except the projects themselves when you are logged in.
          </li>
          <li>
            <strong>PC link</strong> (Workbench): when you connect your board to a program on your PC, what the sketch prints goes to that program, and what it sends goes
            to the sketch. Only to the address you enter, usually your own PC; nothing goes to us. <strong>Link my PC</strong> uses a small helper program for Windows that
            you download and open yourself. It tells this page only what you tick (the song that plays, how busy the PC is), and only while it is linked. You can remove it
            with its icon next to the clock.
          </li>
          <li>
            <strong>Delete my account</strong> (on the Account page: click your initials at the top right) deletes your account, every project saved in it and your lesson progress right away. Logging out
            removes them from that browser; they stay in your account.
          </li>
          <li>
            A share link contains the project itself, encoded in the address. Anyone you give the link to can open a copy; nothing is stored on a server.
          </li>
          <li>
            <strong>Ask AI</strong> sends nothing: it copies a description of your project to your clipboard, and you decide whether to paste it into an AI chat such as Claude
            or ChatGPT. What you paste there is handled under that service's own privacy policy.
          </li>
          <li>
            <strong>The {SITE.name} connector for Claude:</strong> when you use {SITE.name} in Claude, Claude sends the connector what it needs for each request (the parts,
            wires and code of a project, or a share link). The connector builds and simulates the project, answers, and keeps nothing: no accounts, no stored projects,
            and the content of requests is not logged. Your conversation with Claude is handled under Anthropic's privacy policy.
          </li>
          <li>
            The site and the connector are hosted by Vercel. When you load a page or Claude calls the connector, Vercel processes technical data such as IP addresses to
            deliver it and keep the service secure, and keeps short technical logs. See the <a href="https://vercel.com/legal/privacy-policy">Vercel privacy policy</a>.
          </li>
          <li>Pages linked from {SITE.name} (datasheets, manufacturer documentation) are run by others and have their own privacy policies.</li>
        </ul>
      </section>

      {hasLegalNotice() && (
        <section className="panel" id="imprint">
          <h2>Legal notice (Impressum)</h2>
          <address>
            {SITE.owner.name}
            {SITE.owner.address.map((l) => (
              <span key={l}>
                <br />
                {l}
              </span>
            ))}
            <br />
            Email: <a href={`mailto:${SITE.owner.email}`}>{SITE.owner.email}</a>
            {SITE.owner.website && (
              <>
                <br />
                Portfolio: <a href={SITE.owner.website}>{SITE.owner.website.replace('https://', '')}</a>
              </>
            )}
          </address>
          <p className="muted small">Responsible for the content: the person named above.</p>
        </section>
      )}
    </div>
  );
}
