import { buildPabloPrompt } from '../prompts/systemPrompt.js';
import { runAgy } from '../services/agyRunner.js';
import { createBackupSession } from '../services/backupManager.js';
import { printError } from '../ui/banner.js';

export interface FixCommandOptions {
  yes?: boolean;
  safe?: boolean;
  interactive?: boolean;
  effort?: 'low' | 'medium' | 'high';
  model?: string;
  continue?: boolean;
  conversation?: string;
  dryRun?: boolean;
  debug?: boolean;
}

export async function handleFix(issueParts: string[], options: FixCommandOptions): Promise<void> {
  let issue = issueParts.join(' ').trim();
  let debugMode = Boolean(options.debug);

  if (/(?:^|\s)(--debug|-d)(?:\s|$)/i.test(issue)) {
    debugMode = true;
    issue = issue.replace(/(?:^|\s)(--debug|-d)(?:\s|$)/gi, ' ').trim();
  }

  if (!issue) {
    printError('Please specify the issue to fix. Example: pablo fix "docker permission denied"');
    process.exit(1);
  }

  // Create a backup session point for rollback support
  // (skipped for --dry-run so it does not leave an empty restore point that `pablo undo` would pick as "latest")
  const sessionPath = options.dryRun ? undefined : createBackupSession('pablo fix', issue).sessionPath;

  const fullPrompt = buildPabloPrompt('fix', issue, process.cwd(), sessionPath);

  try {
    const exitCode = await runAgy({
      prompt: fullPrompt,
      taskTitle: issue,
      taskMode: 'fix',
      autoApprove: options.safe ? false : (options.yes ?? true),
      interactive: options.interactive,
      effort: options.effort,
      model: options.model,
      continueSession: options.continue,
      conversationId: options.conversation,
      dryRun: options.dryRun,
      sessionPath: sessionPath,
      debug: debugMode,
    });

    if (exitCode !== 0) {
      process.exit(exitCode);
    }
  } catch (err: any) {
    printError(`Execution error: ${err.message || err}`);
    process.exit(1);
  }
}
