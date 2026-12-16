import { SITE, legalComplete } from '../../site';
import { boards } from '../../data';
import thirdParty from '../../thirdParty.json';

/** About, credits, licences, privacy notice and legal notice (Impressum). */
export function About() {
  const glbCredits = boards.filter((b) => b.model3d.glb);
  return (
    <div className="about">
      <section className="panel">
        <h2>About {SITE.name}</h2>
        <p>
          {SITE.name} is a free place to learn electronics: explore real boards in 3D, build circuits, write Arduino code and run it on a virtual board, before you touch
          real hardware. No account, no ads, no tracking.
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

      <section className="panel" id="privacy">
        <h2>Privacy</h2>
        <ul>
          <li>{SITE.name} has no user accounts, sets no cookies and uses no analytics or advertising.</li>
          <li>
            Your projects, mission progress and settings are stored only in your own browser (local storage). They are never sent to us. Clearing your browser data deletes
            them; use Export in My projects to keep a copy.
          </li>
          <li>
            A share link contains the project itself, encoded in the address. Anyone you give the link to can open a copy; nothing is stored on a server.
          </li>
          <li>
            The site is hosted on GitHub Pages. When you load a page, GitHub processes technical data such as your IP address to deliver it and to keep the service secure.
            See the <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub privacy statement</a>.
          </li>
          <li>Pages linked from {SITE.name} (datasheets, manufacturer documentation) are run by others and have their own privacy policies.</li>
        </ul>
      </section>

      <section className="panel" id="imprint">
        <h2>Legal notice (Impressum)</h2>
        {legalComplete() ? (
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
          </address>
        ) : (
          <p className="note warning">The site owner has not filled in the legal notice yet (src/site.ts).</p>
        )}
        <p className="muted small">Responsible for the content: the person named above.</p>
      </section>
    </div>
  );
}
