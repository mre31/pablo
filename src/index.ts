import { Command } from 'commander';
import { handleFix } from './commands/fix.js';
import { handleInspect } from './commands/inspect.js';
import { handleAsk } from './commands/ask.js';
import { handleUndo } from './commands/undo.js';
import { handleDoctor } from './commands/doctor.js';
import { handleInteractiveMenu } from './commands/interactive.js';

const program = new Command();

program
  .name('pablo')
  .description('Pablo - Local Computer-Use and Desktop Troubleshooting Agent')
  .version('1.0.0');

// Global / Shared options helper
function addCommonOptions(command: Command): Command {
  return command
    .option('-y, --yes', 'Auto-approve tool permissions (default in headless mode)')
    .option('--safe', 'Disable automatic tool permission approval')
    .option('-i, --interactive', 'Start an interactive agent session')
    .option('-e, --effort <level>', 'Reasoning effort (low, medium, high)')
    .option('-m, --model <model>', 'Specify model for session (default: gemini-3.8-flash-high)', 'gemini-3.8-flash-high')
    .option('-c, --continue', 'Continue the most recent session')
    .option('--conversation <id>', 'Resume specific conversation by ID')
    .option('--dry-run', 'Display the generated prompt and agy parameters without executing')
    .option('-d, --debug', 'Show live AI outputs and diagnostic stream');
}

// 1. FIX Command
addCommonOptions(
  program
    .command('fix')
    .description('Inspect, diagnose, modify, verify, and fix a problem on the system')
    .argument('<issue...>', 'The issue or repair to perform')
    .action(async (issueParts: string[], options) => {
      await handleFix(issueParts, options);
    })
);

// 2. INSPECT Command
addCommonOptions(
  program
    .command('inspect')
    .description('Safely diagnose and inspect a system component without modifying')
    .argument('<target...>', 'The component, process, or symptom to inspect')
    .action(async (targetParts: string[], options) => {
      await handleInspect(targetParts, options);
    })
);

// 3. ASK Command
addCommonOptions(
  program
    .command('ask')
    .description('Ask a question to the Linux/desktop expert agent')
    .argument('<question...>', 'The question to ask')
    .action(async (questionParts: string[], options) => {
      await handleAsk(questionParts, options);
    })
);

// 4. UNDO Command
program
  .command('undo')
  .description('Rollback and restore configuration files modified in previous fix sessions with AI handover')
  .argument('[sessionId...]', 'Optional session ID to restore')
  .option('-l, --list', 'List all available backup restore points')
  .option('--file-only', 'Only restore files without launching the AI rollback agent')
  .option('-m, --model <model>', 'LLM model to use for rollback agent')
  .option('-e, --effort <effort>', 'Thinking effort (low, medium, high)')
  .option('-d, --debug', 'Show debug logging and verbose agent traces')
  .action(async (sessionIdParts: string[], options) => {
    await handleUndo(sessionIdParts, options);
  });

// 5. DOCTOR Command
program
  .command('doctor')
  .description('Check health of agy, Node.js, and local system environment')
  .action(async () => {
    await handleDoctor();
  });

// 6. INTERACTIVE Command
program
  .command('interactive')
  .description('Open the interactive Pablo menu')
  .action(async () => {
    await handleInteractiveMenu();
  });

// Default behavior when no command is provided
program.action(async () => {
  if (process.argv.length <= 2) {
    await handleInteractiveMenu();
  } else {
    program.help();
  }
});

program.parse(process.argv);
