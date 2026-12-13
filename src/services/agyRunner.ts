import { spawn, execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { constants, homedir } from 'node:os';
import path from 'node:path';
import chalk from 'chalk';
import prompts from 'prompts';
import { printBanner, printError, printInfo, printSuccess, printTaskHeader, printWarning } from '../ui/banner.js';
import { renderMarkdown } from '../ui/markdown.js';
import { createSpinner } from '../ui/spinner.js';
import { PabloTUI, formatToolParams, extractToolActionDescription } from '../ui/tui.js';
import {
  reconcileSessionBackups,
  saveSessionAudit,
  trackAndBackupFile,
  finalizeTrackedFile,
  CommandLogEntry,
  MovedFileItem,
} from './backupManager.js';

/**
 * Detects if the agent is requesting a user decision, choice, or preference.
 */
export function detectUserDecisionRequest(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  if (/<!--\s*PABLO_(?:QUESTION|DECISION)/i.test(text)) return true;
  if (
    /###?\s*(?:Decision\s*Required|Decision\s*Point|User\s*Choice|User\s*Decision|Choice\s*Required)/i.test(
      text
    )
  ) {
    return true;
  }
  if (
    /(?:choose\s*one\s*of|which\s*(?:one\s*do\s*you\s*prefer|option\s*would\s*you\s*like|action\s*to\s*take)|select\s*an\s*option|type\s*your\s*own)/i.test(
      text
    ) &&
    /(?:1[.)]|Recommended)/i.test(text)
  ) {
    return true;
  }
  return false;
}

export interface AgyRunnerOptions {
  prompt: string;
  taskTitle?: string;
  taskMode?: 'fix' | 'ask' | string;
  interactive?: boolean;
  autoApprove?: boolean;
  effort?: 'low' | 'medium' | 'high';
  model?: string;
  continueSession?: boolean;
  conversationId?: string;
  dryRun?: boolean;
  cwd?: string;
  sessionPath?: string;
  debug?: boolean;
  existingTui?: PabloTUI;
}

function tryParseJson(str: string): any {
  if (!str) return null;
  try {
    return JSON.parse(str);
  } catch {
    // Remove trailing commas before closing braces/brackets and fix unquoted keys
    const cleaned = str
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":');
    try {
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }
}

/**
 * Extracts structured decision choice blocks: ```pablo-choice { "question": "...", "options": [...] } ```
 */
export function extractPabloChoice(text: string): { question: string; options: string[] } | null {
  if (!text || typeof text !== 'string') return null;

  // 1. Match ```pablo-choice { ... } ``` or ```pablo-decision { ... } ```
  const codeBlockMatch = text.match(/```(?:pablo-choice|pablo-decision)\s*([\s\S]*?)```/i);
  if (codeBlockMatch) {
    const parsed = tryParseJson(codeBlockMatch[1].trim());
    if (parsed && typeof parsed.question === 'string' && Array.isArray(parsed.options) && parsed.options.length > 0) {
      return {
        question: parsed.question.trim(),
        options: parsed.options.map((o: any) => String(o).trim()).filter(Boolean),
      };
    }
  }

  // 2. Match <!-- PABLO_DECISION { ... } --> or <!-- PABLO_CHOICE { ... } -->
  const htmlCommentMatch = text.match(/<!--\s*PABLO_(?:CHOICE|DECISION)\s*([\s\S]*?)-->/i);
  if (htmlCommentMatch) {
    const parsed = tryParseJson(htmlCommentMatch[1].trim());
    if (parsed && typeof parsed.question === 'string' && Array.isArray(parsed.options) && parsed.options.length > 0) {
      return {
        question: parsed.question.trim(),
        options: parsed.options.map((o: any) => String(o).trim()).filter(Boolean),
      };
    }
  }

  // 3. Fallback: Parse markdown decision list if model formatted as markdown
  const decisionMatch = text.match(
    /(?:###\s*(?:Decision Required|Decision Point|User Choice|Choice):\s*([^\n]+)|([^\n]+\?))\s*\n([\s\S]*?)(?=(?:\n###|\n\*\*TLDR|\n<!--|$))/i
  );
  if (decisionMatch) {
    const question = (decisionMatch[1] || decisionMatch[2] || '').trim();
    const body = decisionMatch[3] || '';
    const optionMatches = [...body.matchAll(/^\s*(?:\d+[\.\)]|[-*])\s+([^\n]+)/gm)];
    const options = optionMatches
      .map((m) => m[1].trim())
      .filter(
        (o) =>
          o.length > 0 &&
          !o.toLowerCase().includes('type custom') &&
          !o.toLowerCase().includes('type your own')
      );
    if (question && options.length >= 2) {
      return { question, options };
    }
  }

  return null;
}

/**
 * Finds the absolute path to the `agy` binary, supporting both Windows and Unix.
 */
export function findAgyBinary(): string {
  const isWin = process.platform === 'win32';
  const userHome = homedir();

  // 1. Try 'where.exe' on Windows or 'which' on Linux/macOS
  try {
    const cmd = isWin ? 'where.exe agy' : 'which agy';
    const found = execSync(cmd, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim().split(/\r?\n/)[0];
    if (found && existsSync(found)) {
      return found;
    }
  } catch {}

  // 2. Search common candidate installation paths
  const candidatePaths = isWin
    ? [
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Antigravity', 'agy.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Google', 'Antigravity', 'bin', 'agy.exe'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Antigravity', 'agy.exe'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Antigravity', 'agy.exe'),
        path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Antigravity', 'agy.exe'),
        path.join(userHome, '.local', 'bin', 'agy.exe'),
        path.join(userHome, 'bin', 'agy.exe'),
      ]
    : [
        path.join(userHome, '.local', 'bin', 'agy'),
        '/usr/local/bin/agy',
        '/usr/bin/agy',
        '/bin/agy',
      ];

  for (const candidate of candidatePaths) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }

  return isWin ? 'agy.exe' : 'agy';
}

/**
 * Builds spawn parameters. A real .exe is spawned directly (no shell), so the prompt can never be
 * interpreted by cmd.exe. Only .cmd/.bat/extensionless shims need a shell on Windows; in that case
 * the command and every argument are quoted so metacharacters (& | > ^ ...) stay inert.
 */
export function getSpawnConfig(
  binary: string,
  args: string[],
  platform: NodeJS.Platform = process.platform
): { command: string; args: string[]; shell: boolean } {
  if (platform !== 'win32' || /\.exe$/i.test(binary)) {
    return { command: binary, args, shell: false };
  }
  const quote = (value: string) => `"${value.replace(/\r?\n/g, ' ').replace(/"/g, '""')}"`;
  return { command: quote(binary), args: args.map(quote), shell: true };
}

/**
 * Normalizes user-friendly model aliases (e.g. "3.8", "gemini-3.8") to agy model identifiers.
 */
export function resolveModelName(model?: string): string {
  if (!model) return 'gemini-3.8-flash-high';
  const m = model.trim().toLowerCase();
  if (m === '3.8' || m === 'gemini-3.8' || m === '3.8-flash' || m === 'flash-3.8' || m === '3.8-high') {
    return 'gemini-3.8-flash-high';
  }
  if (m === '3.8-medium' || m === 'gemini-3.8-medium') {
    return 'gemini-3.8-flash-medium';
  }
  if (m === '3.8-low' || m === 'gemini-3.8-low') {
    return 'gemini-3.8-flash-low';
  }
  if (m === '3.7' || m === 'gemini-3.7') {
    return 'gemini-3.7-flash-high';
  }
  if (m === '3.6' || m === 'gemini-3.6') {
    return 'gemini-3.6-flash-high';
  }
  return model;
}

interface SessionHistory {
  startedAt: number;
  request: string;
  commandLog: CommandLogEntry[];
  movedFiles: MovedFileItem[];
  responses: string[];
}

function getExitCode(code: number | null, signal: NodeJS.Signals | null, status = ''): number {
  if (signal) return 128 + (constants.signals[signal] || 0);
  if (code !== 0) return code ?? 1;
  return !status || status.toUpperCase() === 'SUCCESS' ? 0 : 1;
}

/**
 * Runs agy with a shared history across decisions and follow-up turns.
 */
export async function runAgy(options: AgyRunnerOptions): Promise<number> {
  return runAgyTurn(options, {
    startedAt: Date.now(),
    request: options.taskTitle || 'Executing Task',
    commandLog: [],
    movedFiles: [],
    responses: [],
  });
}

async function runAgyTurn(options: AgyRunnerOptions, history: SessionHistory): Promise<number> {
  const agyBinary = findAgyBinary();
  const args: string[] = [];

  // Default to auto-approving permissions in headless mode unless explicitly disabled
  const shouldAutoApprove = options.autoApprove !== false;
  if (shouldAutoApprove) {
    args.push('--dangerously-skip-permissions');
  }

  if (options.effort) {
    args.push('--effort', options.effort);
  }

  const selectedModel = resolveModelName(options.model || process.env.PABLO_MODEL);
  args.push('--model', selectedModel);

  if (options.continueSession) {
    args.push('--continue');
  }

  if (options.conversationId) {
    args.push('--conversation', options.conversationId);
  }

  // Headless mode always uses stream-json to feed UI state
  if (!options.interactive) {
    args.push('--output-format', 'stream-json');
    args.push('-p', options.prompt);
  } else {
    args.push('-i', options.prompt);
  }

  // Dry run handling: outputs execution plan directly to terminal
  if (options.dryRun) {
    printBanner();
    printInfo('DRY RUN MODE ENABLED');
    if (options.debug) {
      console.log(chalk.yellow('[DEBUG FLAG ACTIVE]'));
    }
    console.log(chalk.cyan(`Executable: ${agyBinary}`));
    console.log(chalk.cyan(`Arguments: `), args.slice(0, -1));
    console.log(chalk.gray('──────────────── Full Prompt ────────────────'));
    console.log(renderMarkdown(options.prompt));
    console.log(chalk.gray('─────────────────────────────────────────────'));
    return 0;
  }

  // Interactive mode: hands control over to agy CLI directly
  if (options.interactive) {
    printBanner();
    if (options.taskTitle) {
      printTaskHeader(options.taskTitle, `Mode: ${options.taskMode || 'Interactive'}`);
    }

    return new Promise<number>((resolve, reject) => {
      const spawnCfg = getSpawnConfig(agyBinary, args);
      const child = spawn(spawnCfg.command, spawnCfg.args, {
        stdio: 'inherit',
        cwd: options.cwd || process.cwd(),
        shell: spawnCfg.shell,
        env: {
          ...process.env,
        },
      });

      child.on('error', (err) => {
        printError(`Failed to start agy process: ${err.message}`);
        reject(err);
      });

      child.on('close', (code, signal) => {
        resolve(getExitCode(code, signal));
      });
    });
  }

  // ─── TUI ALTERNATE SCREEN RUNNER ──────────────────────────────────────────
  const isTTY = Boolean(process.stdout.isTTY);
  const taskTitle = options.taskTitle || 'Executing Task';
  const taskMode = options.taskMode || 'agent';

  let tui: PabloTUI | null = null;
  let nonTtySpinner: any = null;
  const startTimestamp = Date.now();

  if (!isTTY) {
    nonTtySpinner = createSpinner(`Pablo: ${taskTitle}...`).start();
  }

  return new Promise<number>((resolve, reject) => {
    let lineBuffer = '';
    let accumulatedResponse = '';
    let latestThought = '';
    let rawFallbackBuffer = '';
    let stderrBuffer = '';
    let resultStatus = '';
    let resultUsage: any = null;
    let resultDuration: number | null = null;
    const commandLog = history.commandLog;
    const movedFiles = history.movedFiles;
    let spawnFailed = false;
    let currentActiveTool: { name: string; parameters: any; startedAt: number } | null = null;

    const processJsonLine = (line: string) => {
      if (!line.trim()) return;
      try {
        const data = JSON.parse(line);

        if (data.event === 'init') {
          tui?.setStatus('Evaluating system state...');
        } else if (data.event === 'step_update') {
          const step = data.step_update;
          if (!step) return;

          if (step.step_type === 'tool') {
            if (step.state === 'ACTIVE') {
              currentActiveTool = {
                name: step.tool_name,
                parameters: step.tool_info?.parameters,
                startedAt: Date.now(),
              };

              // Active pre-backup of files before modification
              if (options.sessionPath) {
                if (step.tool_name === 'replace_file_content' || step.tool_name === 'write_to_file') {
                  const target = step.tool_info?.parameters?.TargetFile || step.tool_info?.parameters?.AbsolutePath;
                  if (target && typeof target === 'string') {
                    trackAndBackupFile(options.sessionPath, target);
                  }
                }
              }

              const paramSummary = formatToolParams(step.tool_name, step.tool_info?.parameters);
              const actionDesc = extractToolActionDescription(step.tool_name, step.tool_info?.parameters, latestThought);
              tui?.toolStarted(step.tool_name, paramSummary, actionDesc);
              latestThought = '';
            } else if (step.state === 'DONE' || step.state === 'ERROR') {
              const isOk = step.state === 'DONE';
              const toolParams = step.tool_info?.parameters || currentActiveTool?.parameters;
              const toolOutput = step.tool_info?.output;
              const toolError = step.tool_info?.error?.message;
              const cmd = toolParams?.CommandLine ? String(toolParams.CommandLine) : undefined;
              const targetFile = toolParams?.TargetFile || toolParams?.AbsolutePath;

              if (options.sessionPath && targetFile) {
                if (step.tool_name === 'replace_file_content' || step.tool_name === 'write_to_file') {
                  finalizeTrackedFile(options.sessionPath, String(targetFile));
                }
              }

              if (cmd && isOk) {
                const mvMatch = cmd.match(/(?:^|&&|;)\s*mv\s+(?:-[a-zA-Z]+\s+)*([^\s]+)\s+([^\s]+)/);
                if (mvMatch) {
                  movedFiles.push({ from: mvMatch[1], to: mvMatch[2] });
                }
              }

              commandLog.push({
                stepIndex: step.step_index,
                toolName: step.tool_name,
                command: cmd,
                targetFile: targetFile ? String(targetFile) : undefined,
                status: isOk ? 'ok' : 'error',
                durationSeconds: step.duration_seconds,
                output: toolOutput ? String(toolOutput) : undefined,
                error: toolError ? String(toolError) : undefined,
                timestamp: new Date().toISOString(),
              });

              currentActiveTool = null;

              if (isOk) {
                tui?.toolFinished(step.tool_name, 'ok', step.duration_seconds);
              } else {
                tui?.toolFinished(step.tool_name, 'error', step.duration_seconds);
              }
            }
          } else if (step.step_type === 'agent_response') {
            if (step.text_delta) {
              accumulatedResponse += step.text_delta;
              latestThought += step.text_delta;
              tui?.appendStreamingThought(step.text_delta);
            } else if (step.response) {
              accumulatedResponse = step.response;
              latestThought = step.response;
              tui?.appendStreamingThought(step.response);
            }
            if (step.usage) {
              tui?.setTokenStats(step.usage);
            }
          }
        } else if (data.event === 'result') {
          if (data.result) {
            if (data.result.status) {
              resultStatus = data.result.status;
            }
            if (data.result.response) {
              accumulatedResponse = data.result.response;
            }
            if (data.result.usage) {
              resultUsage = data.result.usage;
              tui?.setTokenStats(data.result.usage);
            }
            if (data.result.duration_seconds !== undefined) {
              resultDuration = data.result.duration_seconds;
            }
          }
        }
      } catch {
        // Fallback for non-JSON lines
        if (!line.startsWith('{"') && line.trim().length > 0) {
          rawFallbackBuffer += line + '\n';
        }
      }
    };

    const spawnCfg = getSpawnConfig(agyBinary, args);
    const child = spawn(spawnCfg.command, spawnCfg.args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd: options.cwd || process.cwd(),
      shell: spawnCfg.shell,
      env: {
        ...process.env,
      },
    });

    if (isTTY) {
      if (options.existingTui) {
        tui = options.existingTui;
      } else {
        tui = new PabloTUI(taskTitle, taskMode, selectedModel, options.effort);
        tui.start(() => {
          try {
            child.kill('SIGINT');
          } catch {}
          process.exit(130);
        });
      }
    }

    child.stdout?.on('data', (chunk) => {
      lineBuffer += chunk.toString();
      const lines = lineBuffer.split('\n');
      lineBuffer = lines.pop() || '';
      for (const line of lines) {
        processJsonLine(line);
      }
    });

    child.stderr?.on('data', (chunk) => {
      stderrBuffer += chunk.toString();
    });

    child.on('error', (err) => {
      spawnFailed = true;
      if (tui) {
        tui.stop();
      }
      if (nonTtySpinner) {
        nonTtySpinner.fail(`Failed to start agy: ${err.message}`);
      } else {
        printError(`Failed to start agy: ${err.message}`);
      }

      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        printWarning(`Could not find 'agy' executable. Please make sure Google Antigravity CLI is installed and in your PATH.`);
      }
      reject(err);
    });

    const finishTurn = async (code: number | null, signal: NodeJS.Signals | null): Promise<number> => {
      // Process any trailing output line
      if (lineBuffer.trim()) {
        processJsonLine(lineBuffer);
        lineBuffer = '';
      }

      const exitCode = getExitCode(code, signal, resultStatus);
      const isSuccess = exitCode === 0;
      const failureMessage = `Pablo failed (exit code ${exitCode}${signal ? `, signal ${signal}` : ''}${resultStatus ? `, status ${resultStatus}` : ''}).`;
      const totalElapsedSec = Math.floor((Date.now() - startTimestamp) / 1000);
      const finalMins = String(Math.floor(totalElapsedSec / 60)).padStart(2, '0');
      const finalSecs = String(totalElapsedSec % 60).padStart(2, '0');
      const finalTimeStr = `${finalMins}:${finalSecs}`;

      // Persist every turn before waiting for input or launching a continuation.
      // Shared history keeps earlier commands, moves, and reports in the snapshot.
      if (options.sessionPath) {
        history.responses.push(
          `### Turn ${history.responses.length + 1}: ${taskTitle}\n\n` +
          `${accumulatedResponse || rawFallbackBuffer || stderrBuffer || '_No response text._'}\n\n` +
          `**Execution:** ${isSuccess ? 'SUCCESS' : failureMessage}`
        );
        const elapsed = Math.floor((Date.now() - history.startedAt) / 1000);
        try {
          reconcileSessionBackups(options.sessionPath);
          saveSessionAudit(options.sessionPath, {
            sessionId: path.basename(options.sessionPath),
            timestamp: new Date(history.startedAt).toISOString(),
            command: options.taskMode ? `pablo ${options.taskMode}` : 'pablo',
            request: history.request,
            model: selectedModel,
            durationStr: `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`,
            commandLog,
            movedFiles,
            finalOutput: history.responses.join('\n\n'),
          });
        } catch (err) {
          throw new Error(`Could not save session audit: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      // Check if the agent requested a decision via ```pablo-choice ... ```
      const choice = extractPabloChoice(accumulatedResponse || rawFallbackBuffer);

      if (isSuccess && choice && tui && isTTY && !options.dryRun) {
        // STAY in the TUI! Prompt user directly in the TUI!
        const userDecision = await tui.promptChoice(choice.question, choice.options);

        // Run next turn seamlessly with the SAME TUI instance!
        return runAgyTurn({
          ...options,
          continueSession: true,
          taskTitle: `${taskTitle} (${userDecision.slice(0, 25)})`,
          prompt: `User selected option: "${userDecision}". Please proceed directly with the required actions, verify, and report the final result.`,
          existingTui: tui,
          sessionPath: options.sessionPath,
        }, history);
      }

      // Clean choice blocks and internal tags from finalOutput before displaying final report
      const cleanOutput = (accumulatedResponse || rawFallbackBuffer)
        .replace(/```(?:pablo-choice|pablo-decision)[\s\S]*?```/gi, '')
        .replace(/<!--\s*PABLO_(?:CHOICE|DECISION|QUESTION)[\s\S]*?-->/gi, '')
        .trim();

      // 1. Task complete: If in interactive TUI, show the scrollable result view with follow-up support!
      if (tui && isTTY && !options.dryRun) {
        const resultText = isSuccess
          ? cleanOutput || 'Task completed.'
          : `${cleanOutput || stderrBuffer.trim()}\n\n${failureMessage}`.trim();
        const resultAction = await tui.showResult(resultText, isSuccess);

        if (resultAction.action === 'followup' && resultAction.followupText) {
          // User asked a follow-up question or command: continue session in the same TUI!
          return runAgyTurn({
            ...options,
            continueSession: true,
            taskTitle: `${taskTitle} › ${resultAction.followupText.slice(0, 22)}`,
            prompt: resultAction.followupText,
            existingTui: tui,
            sessionPath: options.sessionPath,
          }, history);
        }

        // User exited result view ('q', Esc, or empty Enter)
        tui.stop();
      } else if (tui) {
        tui.stop();
      } else if (nonTtySpinner) {
        if (isSuccess) nonTtySpinner.succeed('Agent execution completed.');
        else nonTtySpinner.fail(failureMessage);
      }

      // 2. NOW in normal terminal: render final report once
      printBanner();
      printTaskHeader(
        taskTitle,
        `Mode: ${taskMode.toUpperCase()}${options.debug ? ' [DEBUG ACTIVE]' : ''}\nDuration: ${finalTimeStr}`
      );

      if (cleanOutput.length > 0) {
        console.log(renderMarkdown(cleanOutput));
      } else if (stderrBuffer.trim().length > 0) {
        console.log(chalk.yellow(stderrBuffer.trim()));
      }

      console.log(chalk.dim('─'.repeat(process.stdout.columns || 60)));

      // 3. Print execution summary and token metrics
      if (isSuccess) {
        printSuccess('Pablo completed the task.');
        if (taskMode === 'fix') {
          console.log(chalk.gray(`\nTo undo any modified files from this action, run: `) + chalk.cyan.bold('pablo undo'));
        }
      } else {
        printError(failureMessage);
      }

      if (resultUsage) {
        const inTok = resultUsage.input_tokens ? resultUsage.input_tokens.toLocaleString() : '0';
        const outTok = resultUsage.output_tokens ? resultUsage.output_tokens.toLocaleString() : '0';
        const thinkTok = resultUsage.thinking_tokens ? resultUsage.thinking_tokens.toLocaleString() : '0';
        const totalTok = resultUsage.total_tokens ? resultUsage.total_tokens.toLocaleString() : '0';
        const durStr = resultDuration !== null ? `${resultDuration.toFixed(2)}s` : 'N/A';
        console.log(
          chalk.hex('#8BE9FD')(`Execution Metrics: `) +
            chalk.white(`${totalTok} total tokens`) +
            chalk.gray(` (${inTok} prompt, ${outTok} completion [${thinkTok} thinking])`) +
            chalk.gray(` | Duration: ${durStr}`)
        );
      }
      console.log('');

      return exitCode;
    };

    child.on('close', (code, signal) => {
      if (spawnFailed) return;
      void finishTurn(code, signal).then(resolve).catch((err) => {
        tui?.stop();
        nonTtySpinner?.fail(err.message || String(err));
        reject(err);
      });
    });
  });
}
