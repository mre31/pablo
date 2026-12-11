import { execSync } from 'node:child_process';
import os from 'node:os';
import chalk from 'chalk';
import { findAgyBinary } from '../services/agyRunner.js';
import { isRunningAsAdmin, getBackupsDir, listBackupSessions } from '../services/backupManager.js';
import { printBanner, printSection } from '../ui/banner.js';

export async function handleDoctor(): Promise<void> {
  printBanner();
  printSection('Pablo System Doctor');

  const isWin = process.platform === 'win32';
  const isMac = process.platform === 'darwin';

  // 1. Node.js Environment
  console.log(chalk.bold('Node.js & Host Environment:'));
  console.log(`  ${chalk.green('[OK]')} Node Version: ${chalk.cyan(process.version)}`);
  console.log(`  ${chalk.green('[OK]')} Platform: ${chalk.cyan(process.platform)} (${os.arch()})`);
  console.log(`  ${chalk.green('[OK]')} OS Release: ${chalk.cyan(os.release())}`);
  console.log(`  ${chalk.green('[OK]')} Home Directory: ${chalk.cyan(os.homedir())}`);

  // 2. Antigravity (agy) CLI Check
  console.log(`\n${chalk.bold('Antigravity CLI (agy):')}`);
  const agyPath = findAgyBinary();
  let agyOk = true;
  try {
    const agyHelpOutput = execSync(`"${agyPath}" --help`, {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: isWin ? (process.env.ComSpec || 'cmd.exe') : undefined,
    });
    if (agyHelpOutput.includes('Usage of agy:') || agyHelpOutput.includes('Options:')) {
      console.log(`  ${chalk.green('[OK]')} Binary Path: ${chalk.cyan(agyPath)}`);
      console.log(`  ${chalk.green('[OK]')} Status: ${chalk.green('Ready & Functional')}`);
    } else {
      console.log(`  ${chalk.green('[OK]')} Binary Path: ${chalk.cyan(agyPath)}`);
    }
  } catch (err: any) {
    agyOk = false;
    console.log(`  ${chalk.red('[ERROR]')} agy check failed: ${chalk.red(err.message)}`);
  }

  // 3. OS-Specific Desktop & System Diagnostics
  if (isWin) {
    console.log(`\n${chalk.bold('Windows Desktop & Environment:')}`);
    const winVer = os.version ? os.version() : os.release();
    console.log(`  ${chalk.blue('[INFO]')} Windows Build: ${chalk.cyan(winVer)}`);

    // Shell check
    let shellName = 'Command Prompt (cmd.exe)';
    if (process.env.PSModulePath) {
      shellName = process.env.PWSH ? 'PowerShell 7+ (pwsh)' : 'Windows PowerShell';
    }
    console.log(`  ${chalk.blue('[INFO]')} Active Shell: ${chalk.cyan(shellName)}`);

    // Administrator privileges check
    const isAdmin = isRunningAsAdmin();
    if (isAdmin) {
      console.log(`  ${chalk.green('[OK]')} Privileges: ${chalk.green('Elevated (Administrator)')}`);
    } else {
      console.log(`  ${chalk.blue('[INFO]')} Privileges: ${chalk.yellow('Standard User')} (Run terminal as Administrator for system-wide repairs)`);
    }

    // Detect Windows Package Managers
    const winPMs = ['winget', 'choco', 'scoop'];
    const detectedWinPMs: string[] = [];
    for (const pm of winPMs) {
      try {
        execSync(`where.exe ${pm}`, { stdio: 'ignore' });
        detectedWinPMs.push(pm);
      } catch {}
    }
    console.log(`  ${chalk.blue('[INFO]')} Package Managers: ${chalk.cyan(detectedWinPMs.join(', ') || 'None detected')}`);

    // Detect WSL
    try {
      execSync('where.exe wsl', { stdio: 'ignore' });
      console.log(`  ${chalk.blue('[INFO]')} WSL (Windows Subsystem for Linux): ${chalk.green('Available')}`);
    } catch {
      console.log(`  ${chalk.blue('[INFO]')} WSL (Windows Subsystem for Linux): ${chalk.gray('Not Installed')}`);
    }
  } else if (!isMac) {
    // Linux Environment
    console.log(`\n${chalk.bold('Desktop & Linux Info:')}`);
    const desktopEnv = process.env.XDG_CURRENT_DESKTOP || process.env.DESKTOP_SESSION || 'Unknown';
    const sessionType = process.env.XDG_SESSION_TYPE || 'Unknown';
    console.log(`  ${chalk.blue('[INFO]')} Desktop Session: ${chalk.cyan(desktopEnv)}`);
    console.log(`  ${chalk.blue('[INFO]')} Display Server: ${chalk.cyan(sessionType)}`);

    // Detect Linux Package Managers
    const linuxPMs = ['dnf', 'apt', 'pacman', 'zypper', 'flatpak', 'snap'];
    const detectedLinuxPMs: string[] = [];
    for (const pm of linuxPMs) {
      try {
        execSync(`which ${pm}`, { stdio: 'ignore' });
        detectedLinuxPMs.push(pm);
      } catch {}
    }
    console.log(`  ${chalk.blue('[INFO]')} Package Managers: ${chalk.cyan(detectedLinuxPMs.join(', ') || 'None detected')}`);

    // Systemd check
    try {
      const systemdStatus = execSync('systemctl is-system-running 2>/dev/null', { encoding: 'utf8' }).trim();
      console.log(`  ${chalk.blue('[INFO]')} Init System (systemd): ${chalk.cyan(systemdStatus || 'active')}`);
    } catch {}

    // Sudo check
    try {
      execSync('sudo -n true 2>/dev/null');
      console.log(`  ${chalk.green('[OK]')} Sudo: ${chalk.green('Passwordless / Cached')}`);
    } catch {
      console.log(`  ${chalk.blue('[INFO]')} Sudo: ${chalk.gray('Password required for root actions')}`);
    }
  }

  // 4. Pablo Backup Storage Status
  const backupsDir = getBackupsDir();
  const sessions = listBackupSessions();
  console.log(`\n${chalk.bold('Pablo Storage & Restore Points:')}`);
  console.log(`  ${chalk.blue('[INFO]')} Backups Location: ${chalk.cyan(backupsDir)}`);
  console.log(`  ${chalk.blue('[INFO]')} Active Restore Points: ${chalk.cyan(String(sessions.length))}`);

  if (agyOk) {
    console.log(`\n${chalk.green.bold('Pablo is fully configured and ready to troubleshoot on your machine!')}\n`);
  } else {
    console.log(`\n${chalk.red.bold('Pablo is not ready: the Antigravity CLI (agy) is missing or not working.')}\n`);
    process.exitCode = 1;
  }
}
