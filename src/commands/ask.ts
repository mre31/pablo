import { buildPabloPrompt } from '../prompts/systemPrompt.js';
import { runAgy } from '../services/agyRunner.js';
import { printError } from '../ui/banner.js';

export interface AskCommandOptions {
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

export async function handleAsk(questionParts: string[], options: AskCommandOptions): Promise<void> {
  let question = questionParts.join(' ').trim();
  let debugMode = Boolean(options.debug);

  if (/(?:^|\s)(--debug|-d)(?:\s|$)/i.test(question)) {
    debugMode = true;
    question = question.replace(/(?:^|\s)(--debug|-d)(?:\s|$)/gi, ' ').trim();
  }

  if (!question) {
    printError('Please specify your question. Example: pablo ask "how to set default audio output in PipeWire"');
    process.exit(1);
  }

  const fullPrompt = buildPabloPrompt('ask', question);

  try {
    const exitCode = await runAgy({
      prompt: fullPrompt,
      taskTitle: question,
      taskMode: 'ask',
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
