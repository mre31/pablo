import path from 'node:path';
import chalk from 'chalk';
import { getAnimatedBannerString, getTaskHeaderString, getCompactTaskHeaderString } from './banner.js';
import { renderMarkdown } from './markdown.js';

export interface ToolActionItem {
  name: string;
  detail: string;
  actionText?: string;
  status: 'running' | 'ok' | 'error';
  durationSeconds?: number;
  startedAt?: number;
}

export interface PabloUIState {
  taskTitle: string;
  taskMode: string;
  model: string;
  effort?: string;
  status: string;
  activeTool: ToolActionItem | null;
  toolHistory: ToolActionItem[];
  streamingThought: string;
  tokenStats: {
    input: number;
    output: number;
    thinking: number;
    total: number;
  };
  startTime: number;
  isDone: boolean;
}

const ANSI_REGEX = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

export function stripAnsi(str: string): string {
  return str.replace(ANSI_REGEX, '');
}

export function truncateToWidth(str: string, maxWidth: number): string {
  if (maxWidth <= 0) return '';
  const plain = stripAnsi(str);
  if (plain.length <= maxWidth) return str;
  return plain.slice(0, Math.max(0, maxWidth - 1)) + '…';
}

export function wrapAnsiTextToLines(text: string, maxWidth: number): string[] {
  const lines = text.split('\n');
  const result: string[] = [];
  const safeWidth = Math.max(20, maxWidth);

  for (const rawLine of lines) {
    const plain = stripAnsi(rawLine);
    if (plain.length <= safeWidth) {
      result.push(rawLine);
      continue;
    }

    // Preserve code block box borders and table lines
    if (/^[│╭╰├┌└─\|\+\-]/.test(plain.trim())) {
      result.push(truncateToWidth(rawLine, safeWidth));
      continue;
    }

    // Word wrap regular lines and paragraphs
    const words = rawLine.split(' ');
    let currentLine = '';
    let currentPlainLen = 0;

    for (const word of words) {
      const wordPlainLen = stripAnsi(word).length;
      if (currentPlainLen === 0) {
        currentLine = word;
        currentPlainLen = wordPlainLen;
      } else if (currentPlainLen + 1 + wordPlainLen <= safeWidth) {
        currentLine += ' ' + word;
        currentPlainLen += 1 + wordPlainLen;
      } else {
        result.push(currentLine);
        currentLine = word;
        currentPlainLen = wordPlainLen;
      }
    }
    if (currentLine.length > 0) {
      result.push(currentLine);
    }
  }

  return result;
}

export function ensureEllipsis(text: string): string {
  const clean = text.trim().replace(/\.+$/, '');
  return `${clean}...`;
}

/**
 * Humanizes and formats tool parameters into a compact single-line preview.
 */
export function formatToolParams(toolName: string, params: any): string {
  if (!params || typeof params !== 'object') return '';
  try {
    if (params.CommandLine) return `$ ${params.CommandLine}`;
    if (params.TargetFile) return params.TargetFile;
    if (params.AbsolutePath) return params.AbsolutePath;
    if (params.DirectoryPath) return params.DirectoryPath;
    if (params.Query) return `"${params.Query}" in ${params.SearchPath || '.'}`;
    if (params.query) return `"${params.query}"`;
    if (params.Url) return params.Url;
    if (params.UrlToOpen) return params.UrlToOpen;
    if (params.Action) return `${params.Action} ${params.TaskId || ''}`.trim();

    for (const val of Object.values(params)) {
      if (typeof val === 'string' && val.length > 0) {
        return val.length > 60 ? val.slice(0, 57) + '...' : val;
      }
    }
    const json = JSON.stringify(params);
    return json.length > 60 ? json.slice(0, 57) + '...' : json;
  } catch {
    return '';
  }
}

/**
 * Semantic analyzer providing clean continuous action descriptions in English.
 */
export function getSemanticActionSummary(toolName: string, params: any): string | undefined {
  if (!params || typeof params !== 'object') return undefined;

  if (toolName === 'run_command' && params.CommandLine) {
    const cmd = String(params.CommandLine).trim();
    if (/systemctl.*list|systemctl.*status|systemctl.*is-active|Get-Service|sc(?:\.exe)?\s+query/i.test(cmd)) return 'Inspecting system services...';
    if (/systemctl.*start|restart|stop|Start-Service|Stop-Service|Restart-Service|sc(?:\.exe)?\s+(?:start|stop|restart)|net\s+(?:start|stop)/i.test(cmd)) return 'Updating service state...';
    if (/journalctl|dmesg|Get-WinEvent|Get-EventLog|wevtutil/i.test(cmd)) return 'Inspecting system and event logs...';
    if (/ps\s|top|htop|Get-Process|tasklist|taskkill|Stop-Process/i.test(cmd)) return 'Inspecting running processes...';
    if (/free|vmstat|Get-CimInstance.*Win32_OperatingSystem/i.test(cmd)) return 'Checking memory and resource usage...';
    if (/df\s|lsblk|fdisk|mount|Get-Volume|Get-Disk|diskpart|fsutil/i.test(cmd)) return 'Inspecting disk and storage...';
    if (/ip\s|ifconfig|nmcli|netplan|ping|curl|resolvectl|ipconfig|netsh|Test-NetConnection|Resolve-DnsName/i.test(cmd)) return 'Inspecting network connectivity and configuration...';
    if (/dnf|apt|pacman|zypper|rpm|dpkg|winget|choco|scoop/i.test(cmd)) return 'Checking package manager and dependencies...';
    if (/reg(?:\.exe)?\s+|Get-ItemProperty|Set-ItemProperty|New-ItemProperty/i.test(cmd)) return 'Inspecting registry and system configuration...';
    if (/sfc(?:\.exe)?\s+|dism(?:\.exe)?\s+/i.test(cmd)) return 'Inspecting and repairing system integrity...';
    if (/find|grep|cat|ls|head|tail|dir\s|Get-ChildItem/i.test(cmd)) return 'Inspecting files and contents...';
    if (/wpctl|pactl|alsamixer|pw-cli/i.test(cmd)) return 'Checking audio and media state...';
    if (/hostnamectl|uname|uptime|systeminfo|Get-ComputerInfo/i.test(cmd)) return 'Checking system information...';
    return 'Running command and evaluating...';
  }

  if (toolName === 'view_file' && params.AbsolutePath) {
    const basename = path.basename(params.AbsolutePath);
    return `Inspecting ${basename}...`;
  }

  if ((toolName === 'replace_file_content' || toolName === 'write_to_file') && (params.TargetFile || params.AbsolutePath)) {
    const basename = path.basename(params.TargetFile || params.AbsolutePath);
    return `Updating ${basename}...`;
  }

  if (toolName === 'list_dir' && params.DirectoryPath) {
    const basename = path.basename(params.DirectoryPath) || params.DirectoryPath;
    return `Inspecting ${basename} directory...`;
  }

  if (toolName === 'search_web' && params.query) {
    return `Searching the web: "${params.query}"...`;
  }

  return 'Evaluating system state...';
}

/**
 * Extracts or infers the single active action description.
 */
export function extractToolActionDescription(toolName: string, params: any, latestThought?: string): string {
  if (params && typeof params === 'object') {
    if (params.toolAction && typeof params.toolAction === 'string' && params.toolAction.trim()) {
      return ensureEllipsis(params.toolAction);
    }
    if (params.toolSummary && typeof params.toolSummary === 'string' && params.toolSummary.trim()) {
      return ensureEllipsis(params.toolSummary);
    }
    if (params.Description && typeof params.Description === 'string' && params.Description.trim()) {
      return ensureEllipsis(params.Description);
    }
    if (params.Instruction && typeof params.Instruction === 'string' && params.Instruction.trim()) {
      return ensureEllipsis(params.Instruction);
    }
  }

  if (latestThought && latestThought.trim()) {
    const trimmed = latestThought.trim().replace(/^[•\-\*]\s*/, '');
    const firstLine = trimmed.split('\n')[0].trim();
    if (firstLine.length > 0 && firstLine.length <= 80 && !firstLine.startsWith('{') && !firstLine.startsWith('#')) {
      return ensureEllipsis(firstLine);
    }
  }

  return getSemanticActionSummary(toolName, params) || 'Evaluating system state...';
}

/**
 * Single-line Execution TUI in the terminal alternate screen buffer.
 * Displays the classic Pablo banner and mission header once,
 * and maintains a calm, continuous single-line action status until the next operation.
 */
export interface PromptState {
  question: string;
  options: string[];
  selectedIndex: number;
  isTypingCustom: boolean;
  customText: string;
}

export interface ResultViewState {
  rawMarkdown: string;
  contentLines: string[];
  scrollOffset: number;
  followupInput: string;
  totalDurationStr: string;
  outcome: 'Completed' | 'Failed';
}

export class PabloTUI {
  private state: PabloUIState;
  private timer: NodeJS.Timeout | null = null;
  private animationTick: number = 0;
  private isAlternateScreenActive: boolean = false;
  private resizeHandler: (() => void) | null = null;
  private boundCleanup: () => void;
  private boundSignal: (signal: NodeJS.Signals) => void;
  private boundFatal: (err: unknown) => void;
  private cachedTaskHeaderLines: string[] = [];
  private keyHandler: ((chunk: Buffer) => void) | null = null;
  private onCancelCallback: (() => void) | null = null;
  private lastTimeStr: string = '';
  private promptState: PromptState | null = null;
  private choiceResolver: ((value: string) => void) | null = null;
  private resultState: ResultViewState | null = null;
  private resultResolver: ((value: { action: 'exit' | 'followup'; followupText?: string }) => void) | null = null;

  constructor(taskTitle: string, taskMode: string, model: string, effort?: string) {
    this.state = {
      taskTitle,
      taskMode,
      model,
      effort,
      status: 'Evaluating system state...',
      activeTool: null,
      toolHistory: [],
      streamingThought: '',
      tokenStats: {
        input: 0,
        output: 0,
        thinking: 0,
        total: 0,
      },
      startTime: Date.now(),
      isDone: false,
    };

    this.boundCleanup = this.cleanupOnExit.bind(this);
    // Restore the terminal AND terminate: a bare listener would swallow the signal / error.
    this.boundSignal = (signal) => {
      this.cleanupOnExit();
      process.exit(signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 129);
    };
    this.boundFatal = (err) => {
      this.cleanupOnExit();
      console.error(err instanceof Error ? err.stack || err.message : String(err));
      process.exit(1);
    };
    this.rebuildTaskHeaderCache('00:00');
  }

  private getFormattedTime(): string {
    const elapsedSec = Math.floor((Date.now() - this.state.startTime) / 1000);
    const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const secs = String(elapsedSec % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }

  private rebuildTaskHeaderCache(timeStr?: string, statusText?: string): void {
    const t = timeStr ?? this.getFormattedTime();
    const modeDetail = statusText
      ? `Mode: ${this.state.taskMode.toUpperCase()} | ${statusText}\nDuration: ${t}`
      : `Mode: ${this.state.taskMode.toUpperCase()}\nDuration: ${t}`;
    const taskHeader = getTaskHeaderString(
      this.state.taskTitle,
      modeDetail
    );
    this.cachedTaskHeaderLines = [...taskHeader.split('\n'), ''];
  }

  public start(onCancel?: () => void): void {
    if (!process.stdout.isTTY) {
      return;
    }

    this.onCancelCallback = onCancel || null;
    this.isAlternateScreenActive = true;

    // 1. Enter alternate screen buffer (\x1b[?1049h), hide cursor (\x1b[?25l),
    //    disable alternate scroll mode (\x1b[?1007l), enable mouse reporting (\x1b[?1000h\x1b[?1002h\x1b[?1006h), clear screen (\x1b[2J\x1b[H)
    process.stdout.write('\x1b[?1049h\x1b[?25l\x1b[?1007l\x1b[?1000h\x1b[?1002h\x1b[?1006h\x1b[2J\x1b[H');

    // 2. Set terminal window title
    process.stdout.write(`\x1b]0;Pablo: ${this.state.taskTitle}\x07`);

    // 3. Put stdin in raw mode so mouse wheel / arrow keys are NOT echoed
    if (process.stdin.isTTY && typeof process.stdin.setRawMode === 'function') {
      try {
        process.stdin.setRawMode(true);
        process.stdin.resume();
        this.keyHandler = (chunk: Buffer) => {
          if (chunk.includes(3) || chunk.includes(4)) {
            this.stop();
            if (this.onCancelCallback) {
              this.onCancelCallback();
            } else {
              process.exit(130);
            }
            return;
          }

          if (this.promptState) {
            this.handleChoiceInput(chunk);
          } else if (this.resultState) {
            this.handleResultInput(chunk);
          }
        };
        process.stdin.on('data', this.keyHandler);
      } catch {}
    }

    // 4. Initial layout calculation and render
    this.lastTimeStr = '';
    this.render();

    // 5. Register resize handler for live responsive re-layout
    this.resizeHandler = () => {
      this.lastTimeStr = '';
      if (this.resultState) {
        const cols = Math.max(40, process.stdout.columns || 80);
        const formatted = renderMarkdown(this.resultState.rawMarkdown);
        this.resultState.contentLines = wrapAnsiTextToLines(formatted, cols - 4);
      }
      process.stdout.write('\x1b[2J\x1b[H');
      this.render();
    };
    process.stdout.on('resize', this.resizeHandler);

    // 6. Register exit and fail-safe handlers
    process.on('SIGINT', this.boundSignal);
    process.on('SIGTERM', this.boundSignal);
    process.on('SIGHUP', this.boundSignal);
    process.on('exit', this.boundCleanup);
    process.on('uncaughtException', this.boundFatal);
    process.on('unhandledRejection', this.boundFatal);

    // 7. Start smooth animation loop (80ms) that flows the banner gradient left-to-right
    this.timer = setInterval(() => {
      this.animationTick = (this.animationTick + 1) % 10000;
      this.render();
    }, 80);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    if (this.resizeHandler) {
      process.stdout.off('resize', this.resizeHandler);
      this.resizeHandler = null;
    }

    if (this.keyHandler && process.stdin.isTTY) {
      process.stdin.off('data', this.keyHandler);
      this.keyHandler = null;
      try {
        process.stdin.setRawMode(false);
        process.stdin.pause();
      } catch {}
    }

    process.removeListener('SIGINT', this.boundSignal);
    process.removeListener('SIGTERM', this.boundSignal);
    process.removeListener('SIGHUP', this.boundSignal);
    process.removeListener('exit', this.boundCleanup);
    process.removeListener('uncaughtException', this.boundFatal);
    process.removeListener('unhandledRejection', this.boundFatal);

    if (this.isAlternateScreenActive) {
      process.stdout.write('\x1b]0;Pablo CLI\x07');
      process.stdout.write('\x1b[?1006l\x1b[?1002l\x1b[?1000l\x1b[?1007h\x1b[?1049l\x1b[?25h');
      this.isAlternateScreenActive = false;
    }
  }

  private cleanupOnExit(): void {
    if (this.keyHandler && process.stdin.isTTY) {
      try {
        process.stdin.setRawMode(false);
        process.stdin.pause();
      } catch {}
    }
    if (this.isAlternateScreenActive) {
      process.stdout.write('\x1b[?1006l\x1b[?1002l\x1b[?1000l\x1b[?1007h\x1b[?1049l\x1b[?25h');
      this.isAlternateScreenActive = false;
    }
  }

  public setStatus(status: string): void {
    this.state.status = ensureEllipsis(status);
    this.render();
  }

  public toolStarted(name: string, detail: string, actionText?: string): void {
    const text = actionText || getSemanticActionSummary(name, { CommandLine: detail }) || 'Evaluating system state...';
    this.state.activeTool = {
      name,
      detail,
      actionText: text,
      status: 'running',
      startedAt: Date.now(),
    };
    this.state.status = text;
    this.render();
  }

  public toolFinished(name: string, status: 'ok' | 'error', durationSeconds?: number): void {
    if (this.state.activeTool) {
      const dur = durationSeconds ?? (this.state.activeTool.startedAt ? (Date.now() - this.state.activeTool.startedAt) / 1000 : 0);
      this.state.toolHistory.push({
        name: this.state.activeTool.name,
        detail: this.state.activeTool.detail,
        actionText: this.state.activeTool.actionText,
        status,
        durationSeconds: dur,
      });
      // Continue showing the current action description smoothly until the next action starts
      if (this.state.activeTool.actionText) {
        this.state.status = this.state.activeTool.actionText;
      }
      this.state.activeTool = null;
    }
    this.render();
  }

  public appendStreamingThought(delta: string): void {
    this.state.streamingThought += delta;
  }

  public setTokenStats(tokens: { input?: number; output?: number; thinking?: number; total?: number }): void {
    if (tokens.input !== undefined) this.state.tokenStats.input = tokens.input;
    if (tokens.output !== undefined) this.state.tokenStats.output = tokens.output;
    if (tokens.thinking !== undefined) this.state.tokenStats.thinking = tokens.thinking;
    if (tokens.total !== undefined) this.state.tokenStats.total = tokens.total;
    this.render();
  }

  public getElapsedTimeSeconds(): number {
    return Math.floor((Date.now() - this.state.startTime) / 1000);
  }

  public getTokensSummary(): { input: number; output: number; thinking: number; total: number } {
    return { ...this.state.tokenStats };
  }

  /**
   * Builds the steady, single dynamic execution line without flickering status changes.
   */
  private formatExecutionLine(cols: number): string {
    const currentText = this.state.activeTool?.actionText || this.state.status;
    const executionText = `${chalk.hex('#FFA07A')('>')} ${chalk.bold.white(currentText)}`;

    return truncateToWidth(executionText, cols);
  }

  public promptChoice(question: string, rawOptions: string[]): Promise<string> {
    return new Promise((resolve) => {
      const options = [...rawOptions, 'Type custom response...'];
      this.promptState = {
        question,
        options,
        selectedIndex: 0,
        isTypingCustom: false,
        customText: '',
      };
      this.choiceResolver = resolve;
      this.render();
    });
  }

  private handleChoiceInput(chunk: Buffer): void {
    if (!this.promptState) return;
    const p = this.promptState;
    const customOptionIndex = p.options.length - 1;

    // A) In custom write-in typing mode:
    if (p.isTypingCustom) {
      if (chunk[0] === 13 || chunk[0] === 10) {
        const text = p.customText.trim();
        if (text.length > 0) {
          this.submitChoice(text);
        }
        return;
      }

      if (chunk[0] === 27 && chunk.length === 1) {
        p.isTypingCustom = false;
        p.customText = '';
        this.render();
        return;
      }

      if (chunk[0] === 127 || chunk[0] === 8) {
        p.customText = Array.from(p.customText).slice(0, -1).join('');
        this.render();
        return;
      }

      if (!chunk.includes(27)) {
        const charStr = chunk.toString('utf-8');
        if (charStr) {
          p.customText += charStr;
          this.render();
        }
      }
      return;
    }

    // B) In option selection mode:
    // Arrow Up or 'k'
    if ((chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 65) || chunk[0] === 107) {
      p.selectedIndex = (p.selectedIndex - 1 + p.options.length) % p.options.length;
      this.render();
      return;
    }

    // Arrow Down or 'j'
    if ((chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 66) || chunk[0] === 106) {
      p.selectedIndex = (p.selectedIndex + 1) % p.options.length;
      this.render();
      return;
    }

    // Number keys: 1, 2, 3...
    if (chunk[0] >= 49 && chunk[0] <= 57) {
      const numIdx = chunk[0] - 49;
      if (numIdx < p.options.length) {
        p.selectedIndex = numIdx;
        if (numIdx === customOptionIndex) {
          p.isTypingCustom = true;
          p.customText = '';
        }
        this.render();
        return;
      }
    }

    // Enter: select highlighted option
    if (chunk[0] === 13 || chunk[0] === 10) {
      if (p.selectedIndex === customOptionIndex) {
        p.isTypingCustom = true;
        p.customText = '';
        this.render();
      } else {
        this.submitChoice(p.options[p.selectedIndex]);
      }
      return;
    }
  }

  private submitChoice(value: string): void {
    const resolver = this.choiceResolver;
    this.promptState = null;
    this.choiceResolver = null;
    this.state.status = `User choice applied: ${value}`;
    process.stdout.write('\x1b[2J\x1b[H');
    this.render();
    if (resolver) {
      resolver(value);
    }
  }

  public showResult(markdownContent: string, success = true): Promise<{ action: 'exit' | 'followup'; followupText?: string }> {
    return new Promise((resolve) => {
      const cols = Math.max(40, process.stdout.columns || 80);
      const formatted = renderMarkdown(markdownContent);
      const wrappedLines = wrapAnsiTextToLines(formatted, cols - 4);

      const totalElapsedSec = Math.floor((Date.now() - this.state.startTime) / 1000);
      const mins = String(Math.floor(totalElapsedSec / 60)).padStart(2, '0');
      const secs = String(totalElapsedSec % 60).padStart(2, '0');
      const totalDurationStr = `${mins}:${secs}`;

      this.resultState = {
        rawMarkdown: markdownContent,
        contentLines: wrappedLines,
        scrollOffset: 0,
        followupInput: '',
        totalDurationStr,
        outcome: success ? 'Completed' : 'Failed',
      };
      this.resultResolver = resolve;

      this.lastTimeStr = totalDurationStr;
      this.rebuildTaskHeaderCache(totalDurationStr, success ? 'COMPLETED' : 'FAILED');

      process.stdout.write('\x1b[2J\x1b[H');
      this.render();
    });
  }

  private submitFollowup(text: string): void {
    const resolver = this.resultResolver;
    this.resultState = null;
    this.resultResolver = null;
    this.state.status = `Processing follow-up: "${text.length > 40 ? text.slice(0, 37) + '...' : text}"...`;
    this.state.activeTool = null;
    this.rebuildTaskHeaderCache(undefined);
    process.stdout.write('\x1b[2J\x1b[H');
    this.render();
    if (resolver) {
      resolver({ action: 'followup', followupText: text });
    }
  }

  private exitResultView(): void {
    const resolver = this.resultResolver;
    this.resultState = null;
    this.resultResolver = null;
    if (resolver) {
      resolver({ action: 'exit' });
    }
  }

  private handleResultInput(chunk: Buffer): void {
    if (!this.resultState) return;
    const r = this.resultState;
    const str = chunk.toString('utf-8');

    const rows = Math.max(15, process.stdout.rows || 24);
    const isCompact = rows < 30;
    const headerCount = isCompact ? 4 : (6 + this.cachedTaskHeaderLines.length);
    const footerCount = 3;
    const viewportHeight = Math.max(4, rows - headerCount - footerCount);
    const maxScroll = Math.max(0, r.contentLines.length - viewportHeight);

    // 1. Mouse wheel handling
    // SGR format: \x1b[<64;...M (wheel up) and \x1b[<65;...M (wheel down)
    if (str.includes('\x1b[<64;')) {
      r.scrollOffset = Math.max(0, r.scrollOffset - 3);
      this.render();
      return;
    }
    if (str.includes('\x1b[<65;')) {
      r.scrollOffset = Math.min(maxScroll, r.scrollOffset + 3);
      this.render();
      return;
    }
    // X10 mouse mode
    if (chunk.length >= 6 && chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 77) {
      if (chunk[3] === 96) {
        r.scrollOffset = Math.max(0, r.scrollOffset - 3);
        this.render();
        return;
      }
      if (chunk[3] === 97) {
        r.scrollOffset = Math.min(maxScroll, r.scrollOffset + 3);
        this.render();
        return;
      }
      return;
    }
    // Ignore other mouse click/motion sequences
    if (str.startsWith('\x1b[<')) {
      return;
    }

    // 2. Keyboard scrolling keys
    // Up arrow (\x1b[A)
    if (chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 65) {
      r.scrollOffset = Math.max(0, r.scrollOffset - 1);
      this.render();
      return;
    }

    // Down arrow (\x1b[B)
    if (chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 66) {
      r.scrollOffset = Math.min(maxScroll, r.scrollOffset + 1);
      this.render();
      return;
    }

    // Page Up (\x1b[5~)
    if (chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 53 && chunk[3] === 126) {
      r.scrollOffset = Math.max(0, r.scrollOffset - viewportHeight);
      this.render();
      return;
    }

    // Page Down (\x1b[6~)
    if (chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 54 && chunk[3] === 126) {
      r.scrollOffset = Math.min(maxScroll, r.scrollOffset + viewportHeight);
      this.render();
      return;
    }

    // Home (\x1b[H or \x1b[1~)
    if ((chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 72) || (chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 49 && chunk[3] === 126)) {
      r.scrollOffset = 0;
      this.render();
      return;
    }

    // End (\x1b[F or \x1b[4~)
    if ((chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 70) || (chunk[0] === 27 && chunk[1] === 91 && chunk[2] === 52 && chunk[3] === 126)) {
      r.scrollOffset = maxScroll;
      this.render();
      return;
    }

    // 3. Exit keys: 'q' or 'Q' when followupInput is empty
    if ((chunk[0] === 113 || chunk[0] === 81) && r.followupInput.length === 0) {
      this.exitResultView();
      return;
    }

    // Esc
    if (chunk[0] === 27 && chunk.length === 1) {
      if (r.followupInput.length > 0) {
        r.followupInput = '';
        this.render();
      } else {
        this.exitResultView();
      }
      return;
    }

    // Enter (\r, \n)
    if (chunk[0] === 13 || chunk[0] === 10) {
      const text = r.followupInput.trim();
      if (text.length > 0) {
        this.submitFollowup(text);
      } else {
        this.exitResultView();
      }
      return;
    }

    // Backspace (127, 8)
    if (chunk[0] === 127 || chunk[0] === 8) {
      if (r.followupInput.length > 0) {
        r.followupInput = Array.from(r.followupInput).slice(0, -1).join('');
        this.render();
      }
      return;
    }

    // Printable characters
    if (!chunk.includes(27)) {
      const charStr = chunk.toString('utf-8');
      if (charStr) {
        r.followupInput += charStr;
        this.render();
      }
    }
  }

  /**
   * Smoothly updates the display in the alternate screen buffer.
   * On every 80ms tick, advances the banner gradient flowing smoothly from left to right.
   * On seconds boundary, updates the Mission header box with the live counter.
   */
  public render(): void {
    if (!this.isAlternateScreenActive || !process.stdout.isTTY) {
      return;
    }

    const timeStr = this.getFormattedTime();
    if (timeStr !== this.lastTimeStr && !this.resultState) {
      this.lastTimeStr = timeStr;
      this.rebuildTaskHeaderCache(timeStr);
    }

    // Gradient wave flowing left-to-right (period ~3.2s)
    const phase = (this.animationTick * 0.025) % 1;
    const animatedBanner = getAnimatedBannerString(phase).trimEnd();
    const bannerLines = animatedBanner.split('\n');

    const cols = Math.max(40, process.stdout.columns || 80);
    const rows = Math.max(15, process.stdout.rows || 24);

    // ─── 1. RESULT VIEW (Scrollable Markdown Viewport + Follow-up Prompt) ─────
    if (this.resultState) {
      const r = this.resultState;
      const isCompact = rows < 30;

      let headerSectionLines: string[] = [];
      if (isCompact) {
        const compactHeader = getCompactTaskHeaderString(
          this.state.taskTitle,
          `Mode: ${this.state.taskMode.toUpperCase()} • ${r.outcome} • Duration: ${r.totalDurationStr}`
        );
        headerSectionLines = [...compactHeader.split('\n'), ''];
      } else {
        headerSectionLines = [
          ...bannerLines,
          ...this.cachedTaskHeaderLines,
        ];
      }

      const footerLinesCount = 3;
      const headerCount = headerSectionLines.length;
      const viewportHeight = Math.max(4, rows - headerCount - footerLinesCount);
      const maxScroll = Math.max(0, r.contentLines.length - viewportHeight);
      r.scrollOffset = Math.min(r.scrollOffset, maxScroll);

      const visibleLines: string[] = [];
      for (let i = 0; i < viewportHeight; i++) {
        const lineIdx = r.scrollOffset + i;
        if (lineIdx < r.contentLines.length) {
          visibleLines.push(truncateToWidth(r.contentLines[lineIdx], cols));
        } else {
          visibleLines.push('');
        }
      }

      const totalLines = r.contentLines.length;
      const startLine = totalLines === 0 ? 0 : r.scrollOffset + 1;
      const endLine = Math.min(totalLines, r.scrollOffset + viewportHeight);
      const scrollPercent = totalLines <= viewportHeight
        ? 'All'
        : `${Math.round(((r.scrollOffset + viewportHeight) / totalLines) * 100)}%`;

      const scrollInfoLine = `${chalk.dim('─'.repeat(2))} ${chalk.cyan('[↑/↓/PageUp/PageDown/Mouse Wheel]')} ${chalk.gray(`Lines ${startLine}-${endLine}/${totalLines} (${scrollPercent})`)} ${chalk.dim('•')} ${chalk.yellow('[q / Esc] Exit')} ${chalk.dim('─'.repeat(Math.max(2, cols - 65)))}`;

      const cursorChar = Math.floor(this.animationTick / 4) % 2 === 0 ? chalk.cyan('█') : ' ';
      const promptText = r.followupInput.length > 0
        ? `${chalk.hex('#FFA07A').bold('❯ Follow-up:')} ${chalk.white.bold(r.followupInput)}${cursorChar}`
        : `${chalk.hex('#FFA07A').bold('❯ Follow-up (type question or instruction):')} ${cursorChar}`;

      const allLines = [
        ...headerSectionLines,
        ...visibleLines,
        truncateToWidth(scrollInfoLine, cols),
        truncateToWidth(promptText, cols),
      ];

      const frame = '\x1b[H' + allLines.map((l) => l + '\x1b[K').join('\n') + '\n\x1b[J';
      process.stdout.write(frame);
      return;
    }

    // ─── 2. RUNNING EXECUTION OR CHOICE PROMPT VIEW ───────────────────────────
    let bottomLines: string[] = [];

    if (this.promptState) {
      const p = this.promptState;
      const customOptionIndex = p.options.length - 1;

      const questionLine = `${chalk.bold.hex('#00FFFF')('?')} ${chalk.bold.white(p.question)}`;
      const optionLines = p.options.map((opt, idx) => {
        const isSelected = idx === p.selectedIndex;
        const isCustomOption = idx === customOptionIndex;
        const numPrefix = `${idx + 1}. `;

        if (isSelected && p.isTypingCustom && isCustomOption) {
          return `  ${chalk.hex('#FFA07A').bold('❯')} ${chalk.hex('#FFA07A').bold(`${numPrefix}Custom input:`)} ${chalk.white.bold(p.customText)}${chalk.cyan('█')}`;
        }

        if (isSelected) {
          return `  ${chalk.hex('#FFA07A').bold('❯')} ${chalk.hex('#00FFFF').bold(`${numPrefix}${opt}`)}`;
        } else {
          return `    ${chalk.gray(`${numPrefix}${opt}`)}`;
        }
      });

      const helperLine = p.isTypingCustom
        ? chalk.gray('(Press Enter when done, Esc to cancel)')
        : chalk.gray('(Use Up/Down arrows or 1-' + p.options.length + ' to select, then press Enter)');

      bottomLines = [
        questionLine,
        '',
        ...optionLines,
        '',
        helperLine,
      ];
    } else {
      bottomLines = [this.formatExecutionLine(cols)];
    }

    const allLines = [
      ...bannerLines,
      ...this.cachedTaskHeaderLines,
      ...bottomLines,
    ];

    const frame = '\x1b[H' + allLines.map((l) => l + '\x1b[K').join('\n') + '\n\x1b[J';
    process.stdout.write(frame);
  }
}
