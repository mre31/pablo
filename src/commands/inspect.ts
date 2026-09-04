import { buildPabloPrompt } from '../prompts/systemPrompt.js';
import { runAgy } from '../services/agyRunner.js';
import { printError } from '../ui/banner.js';

export interface InspectCommandOptions {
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

export async function handleInspect(targetParts: string[], options: InspectCommandOptions): Promise<void> {
  let target = targetParts.join(' ').trim();
  let debugMode = Boolean(options.debug);

  if (/(?:^|\s)(--debug|-d)(?:\s|$)/i.test(target)) {
    debugMode = true;
    target = target.replace(/(?:^|\s)(--debug|-d)(?:\s|$)/gi, ' ').trim();
  }

  if (!target) {
    printError('Please specify what to inspect. Example: pablo inspect "bluetooth service status"');
    process.exit(1);
  }

  const fullPrompt = buildPabloPrompt('inspect', target);

  try {
    const exitCode = await runAgy({
      prompt: fullPrompt,
      taskTitle: target,
      taskMode: 'inspect',
      autoApprove: options.safe ? false : (options.yes ?? true),
      interactive: options.interactive,
      effort: options.effort,
      model: options.model,
      continueSession: options.continue,
      conversationId: options.conversation,
      dryRun: options.dryRun,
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
