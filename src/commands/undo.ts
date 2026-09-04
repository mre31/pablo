import chalk from 'chalk';
import { listBackupSessions, restoreSession } from '../services/backupManager.js';
import { runAgy } from '../services/agyRunner.js';
import { buildPabloPrompt } from '../prompts/systemPrompt.js';
import { printBanner, printError, printInfo, printSection, printSuccess } from '../ui/banner.js';

export interface UndoOptions {
  list?: boolean;
  fileOnly?: boolean;
  model?: string;
  effort?: 'low' | 'medium' | 'high';
  debug?: boolean;
}

export async function handleUndo(sessionIdParts: string[], options: UndoOptions): Promise<void> {
  // If listing sessions:
  if (options.list) {
    printBanner();
    printSection('Available Restore Points');
    const sessions = listBackupSessions();

    if (sessions.length === 0) {
      printInfo('No backup restore points found.');
      return;
    }

    console.log(chalk.bold('ID / Timestamp') + ' '.repeat(20) + chalk.bold('Action / Request'));
    console.log(chalk.dim('─'.repeat(75)));

    for (const session of sessions) {
      const dateStr = new Date(session.timestamp).toLocaleString();
      const filesCount = (session.modifiedFiles?.length || 0) + (session.createdFiles?.length || 0);
      const movedCount = session.movedFiles?.length || 0;
      const cmdsCount = session.commandLogCount ? ` | ${session.commandLogCount} command(s)` : '';
      const auditNote = session.auditLogPath ? chalk.cyan(`[Audit Log Saved]`) : '';
      console.log(
        `${chalk.cyan.bold(session.sessionId)} ${chalk.gray(`(${dateStr})`)}\n  ↳ ${chalk.white(
          session.request
        )} ${chalk.gray(`[${filesCount} file(s), ${movedCount} moved${cmdsCount}]`)} ${auditNote}\n`
      );
    }

    console.log(chalk.gray(`To restore a specific point: pablo undo <session-id>\nTo restore the most recent: pablo undo`));
    return;
  }

  const targetId = sessionIdParts.join(' ').trim() || undefined;

  // 1. Perform physical file rollback (delete created, restore modified, revert moved)
  // and load the full session audit markdown
  const restoreResult = await restoreSession(targetId);
  if (!restoreResult) {
    return;
  }

  // If user only wanted file-level rollback without AI agent verification:
  if (options.fileOnly) {
    printSuccess('File-level rollback completed. Skipped AI agent verification (--file-only active).');
    return;
  }

  // 2. Build the Handover prompt for the Undo Agent in a NEW chat session
  const fileSummaryLines: string[] = [];
  if (restoreResult.restoredFiles.length > 0) {
    fileSummaryLines.push(`- Restored from backup:\n${restoreResult.restoredFiles.map((f) => `  * \`${f}\``).join('\n')}`);
  }
  if (restoreResult.removedFiles.length > 0) {
    fileSummaryLines.push(`- Removed created files:\n${restoreResult.removedFiles.map((f) => `  * \`${f}\``).join('\n')}`);
  }
  if (restoreResult.revertedMovedFiles.length > 0) {
    fileSummaryLines.push(
      `- Reverted moved files:\n${restoreResult.revertedMovedFiles.map((m) => `  * \`${m.to}\` moved back to \`${m.from}\``).join('\n')}`
    );
  }
  const fileSummaryText = fileSummaryLines.length > 0 ? fileSummaryLines.join('\n') : '_No file-level changes were recorded._';

  const handoverPrompt = `
================================================================================
PABLO ROLLBACK & UNDO HANDOVER (NEW SESSION)
================================================================================
A rollback has been requested for the previous session:
- Target Session ID: ${restoreResult.sessionId}
- Original Request: "${restoreResult.request}"

Below is the COMPLETE SESSION AUDIT REPORT documenting all file changes, executed commands, and their outputs:

--------------------------------------------------------------------------------
PREVIOUS SESSION AUDIT & COMMAND LOG:
--------------------------------------------------------------------------------
${restoreResult.auditMarkdown || '_Audit log not found._'}
--------------------------------------------------------------------------------

AUTOMATED FILE RESTORATION STATUS (ALREADY EXECUTED):
${fileSummaryText}

YOUR MISSION AS THE UNDO AGENT (NEW CHAT SESSION):
1. Review the previous session's audit log above, especially the executed bash commands, modified configs, and service operations.
2. Check if any background services (systemctl, user services), socket listeners, daemon configs, or caches were started or modified by those commands.
3. Execute any necessary commands to revert those services or system configurations to their pre-session states (e.g. \`systemctl daemon-reload\`, restarting or stopping services, reloading caches, cleaning packages).
4. Verify that the system and desktop environments are clean, functioning, and fully returned to their original state.
5. Provide a clear summary in Markdown of what was reverted and verified.
6. Immediately under the summary, provide a single-line TLDR:
**TLDR:** <one short sentence>
`;

  // 3. Launch the AI agent with the Handover in a fresh conversation!
  printInfo('Launching Rollback Agent with full session handover in a new session...');

  const fullPrompt = buildPabloPrompt('undo', handoverPrompt);

  try {
    const exitCode = await runAgy({
      prompt: fullPrompt,
      taskTitle: `Rollback (Undo): ${restoreResult.request}`,
      taskMode: 'undo',
      model: options.model,
      effort: options.effort,
      debug: options.debug,
    });

    if (exitCode !== 0) {
      process.exit(exitCode);
    }
  } catch (err: any) {
    printError(`Rollback agent error: ${err.message || err}`);
    process.exit(1);
  }
}
