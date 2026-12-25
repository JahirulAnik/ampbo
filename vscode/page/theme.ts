// The Workbench has the colours of VS Code: dark in a dark theme, light in a light one. VS Code writes the kind of
// its theme on the body of the page, and changes it there when the user picks another theme.
import { showTheme } from '../../src/theme';

const DARK = ['vscode-dark', 'vscode-high-contrast'];

/** Called once, before the Workbench is drawn. */
export function followVsCode() {
  const follow = () => showTheme(DARK.includes(document.body.dataset.vscodeThemeKind ?? '') ? 'dark' : 'light');
  follow();
  new MutationObserver(follow).observe(document.body, { attributes: true, attributeFilter: ['data-vscode-theme-kind'] });
}
