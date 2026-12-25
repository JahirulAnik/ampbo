// The Ampbo extension for VS Code. A .ampbo file opens as the Workbench (the page in vscode/page), beside the
// chat of Claude or ChatGPT. The file is the one place where the project lives: what the learner builds is written into
// it, and what an assistant writes into it shows in the Workbench at once. Undo is VS Code's own, so it takes back both.
import { execFile, type ChildProcess } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import * as vscode from 'vscode';
import { boards } from '../src/data';
import { EXAMPLES } from '../src/circuit/examples';
import { newProject } from '../src/circuit/project';
import { projectFileText, readProjectText, type FileNote } from '../src/circuit/projectFile';
import { addGuide, guideIsOld, removeGuide, type GuideOptions } from './guide';
import type { Chat, FromPage, ToPage } from './messages';

const VIEW = 'ampbo.workbench';
const UNO = 'arduino-uno-r3';
/** After the last change: the file is saved, and then checked. */
const SAVE_MS = 400;
const CHECK_MS = 700;
/** A check that takes longer is stopped (a very big project). */
const CHECK_LIMIT_MS = 20_000;

const unix = (text: string) => text.replace(/\r\n/g, '\n');

/** The part of two texts that differs, in whole lines: [start, end in a, end in b]. */
export function changedPart(a: string, b: string): [number, number, number] {
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a[start] === b[start]) start++;
  start = start ? a.lastIndexOf('\n', start - 1) + 1 : 0;
  let end = 0;
  while (end < max - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  // back to the last line end that is the same in both
  const same = a.slice(a.length - end).indexOf('\n');
  end = same < 0 ? 0 : end - same - 1;
  return [start, a.length - end, b.length - end];
}

/** One open project file and its page. */
class Workbench {
  /** Counts what the page was shown. */
  private rev = 0;
  /** The text the Workbench wrote itself: it does not have to be shown again. */
  private own: string | null = null;
  private writing: Promise<void> = Promise.resolve();
  private saveTimer: NodeJS.Timeout | undefined;
  private checkTimer: NodeJS.Timeout | undefined;
  private checking: ChildProcess | undefined;
  private ready = false;

  constructor(
    private doc: vscode.TextDocument,
    private panel: vscode.WebviewPanel,
    private ext: vscode.ExtensionContext,
    private problems: vscode.DiagnosticCollection,
  ) {
    const subs: vscode.Disposable[] = [
      panel.webview.onDidReceiveMessage((m: FromPage) => this.hear(m)),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document !== doc || !e.contentChanges.length) return;
        this.checkSoon();
        if (unix(doc.getText()) === this.own) return;
        this.own = null;
        const undone = e.reason !== undefined;
        this.show(undone ? 'undo' : 'file');
        if (undone && vscode.window.activeTextEditor?.document !== doc) this.saveSoon();
      }),
    ];
    panel.onDidDispose(() => {
      for (const s of subs) s.dispose();
      clearTimeout(this.saveTimer);
      clearTimeout(this.checkTimer);
      this.checking?.kill();
      problems.delete(doc.uri);
      open.delete(this);
    });
    panel.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(ext.extensionUri, 'page')] };
    panel.webview.html = pageHtml(panel.webview, vscode.Uri.joinPath(ext.extensionUri, 'page'));
    this.checkSoon();
  }

  get uri() {
    return this.doc.uri;
  }
  get active() {
    return this.panel.active;
  }

  private say(m: ToPage) {
    if (this.ready) void this.panel.webview.postMessage(m);
  }

  /** Shows what the file says now. */
  private show(by: 'open' | 'file' | 'undo') {
    const text = this.doc.getText();
    const { project, notes } = readProjectText(text);
    this.rev++;
    if (project) return this.say({ type: 'project', rev: this.rev, project, by });
    const first = notes.find((n) => n.severity === 'error');
    this.say({ type: 'broken', rev: this.rev, line: first ? this.doc.positionAt(first.from).line + 1 : 1, message: first?.message ?? 'This is not a whole Ampbo project.' });
  }

  private hear(m: FromPage) {
    switch (m.type) {
      case 'ready':
        this.ready = true;
        return void this.start();
      case 'change':
        this.writing = this.writing.then(() => this.write(m)).catch((e) => void vscode.window.showErrorMessage(`Ampbo could not change the file: ${(e as Error).message}`));
        return;
      case 'undo':
      case 'redo':
        // after the changes that are still on their way
        return void this.writing.then(() => vscode.commands.executeCommand(m.type));
      case 'chat':
        return void openChat(this.ext, m.ai, this, m.fix);
      case 'text':
        return void showAs('default', this.doc.uri, m.line);
    }
  }

  private async start() {
    // a new, empty file becomes a new project
    if (!this.doc.getText().trim()) {
      const name = basename(this.doc.uri.path).replace(/\.[^.]*$/, '').replace(/[-_]+/g, ' ').trim();
      await this.put(projectFileText(newProject(UNO, name ? name[0].toUpperCase() + name.slice(1) : undefined)));
    }
    this.show('open');
  }

  private async write(m: Extract<FromPage, { type: 'change' }>) {
    if (m.rev === this.rev) await this.put(projectFileText(m.project));
  }

  /** Writes the lines that are different into the file. */
  private async put(text: string) {
    const before = this.doc.getText();
    const after = this.doc.eol === vscode.EndOfLine.CRLF ? text.replace(/\n/g, '\r\n') : text;
    if (before === after) return;
    const [start, endBefore, endAfter] = changedPart(before, after);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(this.doc.uri, new vscode.Range(this.doc.positionAt(start), this.doc.positionAt(endBefore)), after.slice(start, endAfter));
    this.own = text;
    if (await vscode.workspace.applyEdit(edit)) this.saveSoon();
    else {
      this.own = null;
      this.show('file');
    }
  }

  private saveSoon() {
    clearTimeout(this.saveTimer);
    if (!vscode.workspace.getConfiguration('ampbo').get<boolean>('saveByItself', true)) return;
    this.saveTimer = setTimeout(() => void this.save(), SAVE_MS);
  }
  async save() {
    await this.writing;
    if (this.doc.isDirty && !this.doc.isUntitled) await this.doc.save();
  }

  // ---------- the Problems list ----------

  private checkSoon() {
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => this.check(), CHECK_MS);
  }

  /** Tests the project in a program of its own, so VS Code never waits for it. Claude reads the result by itself. */
  private check() {
    const { version } = this.doc;
    const text = this.doc.getText();
    const put = (notes: FileNote[]) => {
      if (this.doc.version !== version) return;
      this.problems.set(
        this.doc.uri,
        notes.map((n) => {
          const from = this.doc.positionAt(n.from);
          const to = this.doc.positionAt(n.to);
          const end = to.line === from.line ? to : this.doc.lineAt(from.line).range.end;
          const d = new vscode.Diagnostic(new vscode.Range(from, end), n.message, n.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
          d.source = 'Ampbo';
          return d;
        }),
      );
    };
    this.checking?.kill();
    this.checking = undefined;
    // the code of a stranger's project does not run before the folder is trusted
    if (!vscode.workspace.isTrusted) return put(readProjectText(text).notes);
    const child = execFile(
      process.execPath,
      [join(this.ext.extensionPath, 'check.cjs'), '--json'],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: CHECK_LIMIT_MS, maxBuffer: 4_000_000, windowsHide: true },
      (error, out) => {
        if (this.checking !== child) return;
        this.checking = undefined;
        try {
          put(JSON.parse(out) as FileNote[]);
        } catch {
          log(`The check did not finish: ${error?.message ?? 'no answer'}`);
          put(readProjectText(text).notes);
        }
      },
    );
    this.checking = child;
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(text);
  }
}

const open = new Set<Workbench>();
let output: vscode.OutputChannel | undefined;
const log = (line: string) => (output ??= vscode.window.createOutputChannel('Ampbo')).appendLine(line);

export function pageHtml(web: vscode.Webview, dir: vscode.Uri): string {
  const at = (file: string) => web.asWebviewUri(vscode.Uri.joinPath(dir, file)).toString();
  const own = web.cspSource;
  // 'unsafe-eval': the simulator turns a sketch into JavaScript that can only reach the virtual board
  const rules = [`default-src 'none'`, `script-src ${own} 'unsafe-eval'`, `style-src ${own} 'unsafe-inline'`, `img-src ${own} data: blob:`, `font-src ${own}`, `connect-src ${own} data: blob:`, `worker-src blob:`].join('; ');
  // the right colours from the first picture on; later the page follows VS Code itself (vscode/page/theme.ts)
  const dark = [vscode.ColorThemeKind.Dark, vscode.ColorThemeKind.HighContrast].includes(vscode.window.activeColorTheme.kind);
  return `<!doctype html>
<html lang="en" data-theme="${dark ? 'dark' : 'light'}">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${rules}" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="stylesheet" href="${at('main.css')}" />
    <title>Ampbo</title>
  </head>
  <body>
    <div id="root"><p class="page-loading">Loading…</p></div>
    <script type="module" src="${at('main.js')}"></script>
  </body>
</html>`;
}

// ---------- the chat beside the Workbench ----------

const CHATS: Record<Chat, { name: string; extension: string; needs: string }> = {
  claude: { name: 'Claude', extension: 'anthropic.claude-code', needs: 'the extension “Claude Code” by Anthropic. You log in to it with your own Claude account' },
  chatgpt: { name: 'ChatGPT', extension: 'openai.chatgpt', needs: 'the extension “Codex” by OpenAI. You log in to it with your own ChatGPT account' },
};

async function openChat(ext: vscode.ExtensionContext, ai: Chat, file?: Workbench, fix = false) {
  const chat = CHATS[ai];
  if (!vscode.extensions.getExtension(chat.extension)) {
    const show = 'Show it';
    const answer = await vscode.window.showInformationMessage(`To chat with ${chat.name} here, VS Code needs ${chat.needs}.`, show);
    if (answer === show) await vscode.commands.executeCommand('extension.open', chat.extension);
    return;
  }
  // the assistant reads the guide when its chat starts
  await offerGuide(ext);
  await file?.save();
  const run = (command: string, ...args: unknown[]) => vscode.commands.executeCommand(command, ...args);
  try {
    if (ai === 'chatgpt') await run('chatgpt.openSidebar');
    else if (fix && file) await run('claude-vscode.sidebar.open', { prompt: `The Ampbo project ${vscode.workspace.asRelativePath(file.uri)} cannot be opened. Please repair the file.` });
    else {
      // a chat in a tab comes to the front; else Claude's own panel at the side, so the Workbench keeps its room
      const tab = vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('claudeVSCodePanel')));
      const known = tab ? [] : await vscode.commands.getCommands(true);
      const side = ['claudeVSCodeSidebarSecondary.focus', 'claudeVSCodeSidebar.focus'].find((c) => known.includes(c));
      await run(side ?? 'claude-vscode.editor.openLast');
    }
  } catch (e) {
    void vscode.window.showErrorMessage(`${chat.name} could not be opened: ${(e as Error).message}. Is its extension up to date?`);
  }
}

const GUIDE_KEY = 'ampbo.guide';
function guide(ext: vscode.ExtensionContext): GuideOptions {
  return {
    homes: [join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'skills'), join(homedir(), '.agents', 'skills')],
    checkFile: join(ext.extensionPath, 'check.cjs'),
    exe: process.execPath,
    version: String((ext.extension.packageJSON as { version: string }).version),
    windows: process.platform === 'win32',
  };
}

/** The first time a chat is opened: may Claude and ChatGPT get the guide? */
async function offerGuide(ext: vscode.ExtensionContext) {
  if (ext.globalState.get(GUIDE_KEY)) return;
  const yes = 'Add the guide';
  const no = 'No, thanks';
  const answer = await vscode.window.showInformationMessage(
    'Teach Claude and ChatGPT about Ampbo?',
    {
      modal: true,
      detail: 'Ampbo adds a small guide to your Claude and ChatGPT settings (.claude/skills and .agents/skills in your user folder). It tells them the parts, the pins and how to test a project, so they build it right. You can remove it at any time with the command “Ampbo: Remove the Guide”.',
    },
    yes,
    no,
  );
  if (answer === yes) await writeGuide(ext, false);
  else if (answer === no) await ext.globalState.update(GUIDE_KEY, 'no');
}

async function writeGuide(ext: vscode.ExtensionContext, tell: boolean) {
  try {
    const o = guide(ext);
    const dirs = addGuide(o);
    await ext.globalState.update(GUIDE_KEY, 'yes');
    if (dirs.length < o.homes.length) void vscode.window.showWarningMessage('There is already another skill called “ampbo”. It stays as it is.');
    else if (tell) void vscode.window.showInformationMessage('Claude and ChatGPT have the Ampbo guide now. Start a new chat to use it.');
  } catch (e) {
    void vscode.window.showErrorMessage(`The guide could not be written: ${(e as Error).message}`);
  }
}

// ---------- commands ----------

const activeFile = () => [...open].find((w) => w.active);

/** Shows a file as circuit or as text, in one tab: the other view of it closes. */
async function showAs(view: typeof VIEW | 'default', uri: vscode.Uri | undefined, line?: number) {
  if (!uri) return;
  const selection = line ? new vscode.Range(line - 1, 0, line - 1, 0) : undefined;
  await vscode.commands.executeCommand('vscode.openWith', uri, view, { selection, viewColumn: vscode.ViewColumn.Active });
  const Other = view === VIEW ? vscode.TabInputText : vscode.TabInputCustom;
  const others = vscode.window.tabGroups.activeTabGroup.tabs.filter((t) => t.input instanceof Other && t.input.uri.toString() === uri.toString());
  if (others.length) await vscode.window.tabGroups.close(others);
}

async function newFile() {
  const pick = await vscode.window.showQuickPick(
    [
      { label: '$(circuit-board) Blank project', description: 'only the board', id: '' },
      ...EXAMPLES.map((e) => ({ label: e.title, description: `${e.difficulty} · ${e.minutes} min`, detail: e.summary, id: e.id })),
    ],
    { title: 'New Ampbo project', placeHolder: 'Start blank or from an example' },
  );
  if (!pick) return;
  const uno = boards.find((b) => b.id === UNO)!;
  const project = EXAMPLES.find((e) => e.id === pick.id)?.build(uno) ?? newProject(UNO);
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(join(homedir(), 'Documents'));
  const file = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.ampbo`;
  const uri = await vscode.window.showSaveDialog({ title: 'Where should the project be saved?', defaultUri: vscode.Uri.joinPath(folder, file), filters: { 'Ampbo project': ['ampbo'] } });
  if (!uri) return;
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(projectFileText(project)));
  await vscode.commands.executeCommand('vscode.openWith', uri, VIEW);
}

export function activate(ext: vscode.ExtensionContext) {
  const problems = vscode.languages.createDiagnosticCollection('ampbo');
  const command = (name: string, run: (uri?: vscode.Uri) => unknown) => vscode.commands.registerCommand(`ampbo.${name}`, run);
  ext.subscriptions.push(
    problems,
    vscode.window.registerCustomEditorProvider(
      VIEW,
      {
        resolveCustomTextEditor(doc, panel) {
          open.add(new Workbench(doc, panel, ext, problems));
        },
      },
      // the code keeps running while another tab is in front
      { webviewOptions: { retainContextWhenHidden: true }, supportsMultipleEditorsPerDocument: false },
    ),
    command('new', newFile),
    command('claude', () => openChat(ext, 'claude', activeFile())),
    command('chatgpt', () => openChat(ext, 'chatgpt', activeFile())),
    command('showText', (uri) => showAs('default', uri ?? activeFile()?.uri)),
    command('showCircuit', (uri) => showAs(VIEW, uri ?? vscode.window.activeTextEditor?.document.uri)),
    command('addGuide', () => writeGuide(ext, true)),
    command('removeGuide', async () => {
      const gone = removeGuide(guide(ext).homes);
      await ext.globalState.update(GUIDE_KEY, 'no');
      void vscode.window.showInformationMessage(gone.length ? 'The Ampbo guide is removed from Claude and ChatGPT.' : 'There was no Ampbo guide to remove.');
    }),
  );
  // a new version of Ampbo brings a new guide, but only where the user wanted one
  if (ext.globalState.get(GUIDE_KEY) === 'yes' && guideIsOld(guide(ext))) void writeGuide(ext, false);
}
