// The part of the VS Code API the extension uses (the whole one is the package @types/vscode).
declare module 'vscode' {
  export interface Disposable {
    dispose(): unknown;
  }
  export type Event<T> = (listener: (e: T) => unknown) => Disposable;

  export class Uri {
    static file(path: string): Uri;
    static joinPath(base: Uri, ...parts: string[]): Uri;
    readonly path: string;
    readonly fsPath: string;
    readonly scheme: string;
    toString(): string;
  }
  export class Position {
    constructor(line: number, character: number);
    readonly line: number;
    readonly character: number;
  }
  export class Range {
    constructor(start: Position, end: Position);
    constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number);
    readonly start: Position;
    readonly end: Position;
  }
  export enum EndOfLine {
    LF = 1,
    CRLF = 2,
  }
  export interface TextDocument {
    readonly uri: Uri;
    readonly version: number;
    readonly isDirty: boolean;
    readonly isUntitled: boolean;
    readonly eol: EndOfLine;
    getText(): string;
    positionAt(offset: number): Position;
    lineAt(line: number): { readonly range: Range };
    save(): Thenable<boolean>;
  }
  export interface TextDocumentChangeEvent {
    readonly document: TextDocument;
    readonly contentChanges: readonly unknown[];
    readonly reason: 1 | 2 | undefined;
  }
  export class WorkspaceEdit {
    replace(uri: Uri, range: Range, text: string): void;
  }

  export enum DiagnosticSeverity {
    Error = 0,
    Warning = 1,
    Information = 2,
    Hint = 3,
  }
  export class Diagnostic {
    constructor(range: Range, message: string, severity?: DiagnosticSeverity);
    source?: string;
  }
  export interface DiagnosticCollection extends Disposable {
    set(uri: Uri, diagnostics: readonly Diagnostic[]): void;
    delete(uri: Uri): void;
  }

  export interface Webview {
    options: { enableScripts?: boolean; localResourceRoots?: readonly Uri[] };
    html: string;
    readonly cspSource: string;
    readonly onDidReceiveMessage: Event<any>;
    postMessage(message: unknown): Thenable<boolean>;
    asWebviewUri(uri: Uri): Uri;
  }
  export interface WebviewPanel {
    readonly webview: Webview;
    readonly active: boolean;
    readonly onDidDispose: Event<void>;
  }
  export interface CancellationToken {
    readonly isCancellationRequested: boolean;
  }
  export interface CustomTextEditorProvider {
    resolveCustomTextEditor(document: TextDocument, panel: WebviewPanel, token: CancellationToken): Thenable<void> | void;
  }
  export enum ColorThemeKind {
    Light = 1,
    Dark = 2,
    HighContrast = 3,
    HighContrastLight = 4,
  }
  export enum ViewColumn {
    Active = -1,
    Beside = -2,
  }
  export class TabInputText {
    readonly uri: Uri;
  }
  export class TabInputCustom {
    readonly uri: Uri;
    readonly viewType: string;
  }
  export class TabInputWebview {
    readonly viewType: string;
  }
  export interface Tab {
    readonly input: unknown;
  }
  export interface OutputChannel extends Disposable {
    appendLine(line: string): void;
  }
  export interface QuickPickItem {
    label: string;
    description?: string;
    detail?: string;
  }

  export namespace window {
    const tabGroups: { readonly all: readonly { readonly tabs: readonly Tab[] }[]; readonly activeTabGroup: { readonly tabs: readonly Tab[] }; close(tabs: readonly Tab[]): Thenable<boolean> };
    const activeTextEditor: { readonly document: TextDocument } | undefined;
    const activeColorTheme: { readonly kind: ColorThemeKind };
    function registerCustomEditorProvider(
      viewType: string,
      provider: CustomTextEditorProvider,
      options?: { readonly webviewOptions?: { readonly retainContextWhenHidden?: boolean }; readonly supportsMultipleEditorsPerDocument?: boolean },
    ): Disposable;
    function createOutputChannel(name: string): OutputChannel;
    function showInformationMessage<T extends string>(message: string, ...items: T[]): Thenable<T | undefined>;
    function showInformationMessage<T extends string>(message: string, options: { modal?: boolean; detail?: string }, ...items: T[]): Thenable<T | undefined>;
    function showWarningMessage(message: string): Thenable<string | undefined>;
    function showErrorMessage(message: string): Thenable<string | undefined>;
    function showQuickPick<T extends QuickPickItem>(items: readonly T[], options?: { title?: string; placeHolder?: string }): Thenable<T | undefined>;
    function showSaveDialog(options?: { title?: string; defaultUri?: Uri; filters?: Record<string, string[]> }): Thenable<Uri | undefined>;
  }
  export namespace workspace {
    const isTrusted: boolean;
    const workspaceFolders: readonly { readonly uri: Uri }[] | undefined;
    const onDidChangeTextDocument: Event<TextDocumentChangeEvent>;
    const fs: { writeFile(uri: Uri, content: Uint8Array): Thenable<void> };
    function applyEdit(edit: WorkspaceEdit): Thenable<boolean>;
    function asRelativePath(uri: Uri): string;
    function getConfiguration(section: string): { get<T>(key: string, fallback: T): T };
  }
  export namespace languages {
    function createDiagnosticCollection(name?: string): DiagnosticCollection;
  }
  export namespace commands {
    function registerCommand(command: string, callback: (...args: any[]) => unknown): Disposable;
    function getCommands(filterInternal?: boolean): Thenable<string[]>;
    function executeCommand<T = unknown>(command: string, ...args: unknown[]): Thenable<T>;
  }
  export namespace extensions {
    function getExtension(id: string): { readonly id: string } | undefined;
  }
  export interface ExtensionContext {
    readonly subscriptions: Disposable[];
    readonly extensionUri: Uri;
    readonly extensionPath: string;
    readonly extension: { readonly packageJSON: unknown };
    readonly globalState: { get<T = unknown>(key: string): T | undefined; update(key: string, value: unknown): Thenable<void> };
  }
}
