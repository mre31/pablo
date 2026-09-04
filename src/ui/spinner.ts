import chalk from 'chalk';

/**
 * Solid, Zero-Glitch Status Reporter for Pablo CLI.
 * Completely immune to terminal window resize / VTE reflow artifacts.
 */
export class TerminalSpinner {
  private text: string;
  private startTime: number = Date.now();

  constructor(text: string) {
    this.text = text;
  }

  public start(): this {
    this.startTime = Date.now();

    // Set terminal title bar if supported
    if (process.stdout.isTTY) {
      process.stdout.write(`\x1b]0;Pablo: ${this.text}\x07`);
    }

    console.log(chalk.hex('#FFA07A')(`... ${this.text}`));
    return this;
  }

  public succeed(message: string = 'Agent execution completed.'): void {
    const elapsed = ((Date.now() - this.startTime) / 1000).toFixed(1);

    // Reset terminal title
    if (process.stdout.isTTY) {
      process.stdout.write(`\x1b]0;Pablo CLI\x07`);
    }

    console.log(`${chalk.green('[OK]')} ${chalk.green(message)} ${chalk.dim(`(${elapsed}s)`)}`);
  }

  public fail(message: string = 'Agent execution failed.'): void {
    const elapsed = ((Date.now() - this.startTime) / 1000).toFixed(1);

    // Reset terminal title
    if (process.stdout.isTTY) {
      process.stdout.write(`\x1b]0;Pablo CLI\x07`);
    }

    console.log(`${chalk.red('[FAIL]')} ${chalk.red(message)} ${chalk.dim(`(${elapsed}s)`)}`);
  }
}

export function createSpinner(text: string): TerminalSpinner {
  return new TerminalSpinner(text);
}
