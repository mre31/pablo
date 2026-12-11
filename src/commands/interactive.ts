import prompts from 'prompts';
import chalk from 'chalk';
import { handleFix } from './fix.js';
import { handleInspect } from './inspect.js';
import { handleAsk } from './ask.js';
import { handleUndo } from './undo.js';
import { handleDoctor } from './doctor.js';
import { printBanner, printInfo } from '../ui/banner.js';

export async function handleInteractiveMenu(): Promise<void> {
  printBanner();
  printInfo('Welcome to Pablo interactive mode. Choose an action below:\n');

  const response = await prompts({
    type: 'select',
    name: 'action',
    message: 'What would you like Pablo to do?',
    choices: [
      { title: 'Fix a system/desktop issue', value: 'fix' },
      { title: 'Inspect & Diagnose a component', value: 'inspect' },
      { title: 'Ask a Linux / Desktop question', value: 'ask' },
      { title: 'Undo last fix (Rollback)', value: 'undo' },
      { title: 'Run Pablo Doctor (Health check)', value: 'doctor' },
      { title: 'Exit', value: 'exit' },
    ],
  });

  if (!response.action || response.action === 'exit') {
    console.log(chalk.gray('Goodbye!'));
    process.exit(0);
  }

  if (response.action === 'undo') {
    await handleUndo([], {});
    return;
  }

  if (response.action === 'doctor') {
    await handleDoctor();
    return;
  }

  const promptResponse = await prompts({
    type: 'text',
    name: 'input',
    message: `Describe what to ${response.action}:`,
    validate: (val: string) => (val.trim().length > 0 ? true : 'Please enter a description.'),
  });

  if (typeof promptResponse.input !== 'string' || !promptResponse.input.trim()) {
    console.log(chalk.gray('Cancelled.'));
    return;
  }

  let input = promptResponse.input.trim();
  let isDebug = false;
  if (/(?:^|\s)(--debug|-d)(?:\s|$)/i.test(input)) {
    isDebug = true;
    input = input.replace(/(?:^|\s)(--debug|-d)(?:\s|$)/gi, ' ').trim();
  }

  const autoApprovePrompt = await prompts({
    type: 'confirm',
    name: 'autoApprove',
    message: 'Auto-approve low/medium actions without prompting (-y)?',
    initial: true,
  });

  if (typeof autoApprovePrompt.autoApprove !== 'boolean') {
    // Cancelled prompt: never fall back to auto-approval.
    console.log(chalk.gray('Cancelled.'));
    return;
  }
  const approvalOptions = { yes: autoApprovePrompt.autoApprove, safe: !autoApprovePrompt.autoApprove, debug: isDebug };

  switch (response.action) {
    case 'fix':
      await handleFix([input], approvalOptions);
      break;
    case 'inspect':
      await handleInspect([input], approvalOptions);
      break;
    case 'ask':
      await handleAsk([input], approvalOptions);
      break;
  }
}
