import { existsSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, readdirSync, rmSync, statSync, accessSync, constants } from 'node:fs';
import { execSync } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import chalk from 'chalk';
import { printError, printInfo, printSuccess, printWarning, printSection } from '../ui/banner.js';

export interface BackupItem {
  originalPath: string;
  backupPath: string;
  backupFileName: string;
  timestamp: string;
}

export interface MovedFileItem {
  from: string;
  to: string;
}

export interface CommandLogEntry {
  stepIndex?: number;
  toolName: string;
  command?: string;
  targetFile?: string;
  detail?: string;
  status: 'ok' | 'error';
  durationSeconds?: number;
  output?: string;
  error?: string;
  timestamp: string;
}

export interface SessionManifest {
  sessionId: string;
  timestamp: string;
  command: string;
  request: string;
  modifiedFiles: BackupItem[];
  createdFiles: string[];
  movedFiles?: MovedFileItem[];
  auditLogPath?: string;
  commandLogCount?: number;
}

export interface SessionAuditData {
  sessionId: string;
  timestamp: string;
  command: string;
  request: string;
  model?: string;
  durationStr?: string;
  createdFiles?: string[];
  modifiedFiles?: BackupItem[];
  movedFiles?: MovedFileItem[];
  commandLog?: CommandLogEntry[];
  finalOutput?: string;
}

export interface RestoreResult {
  success: boolean;
  sessionId: string;
  request: string;
  restoredFiles: string[];
  removedFiles: string[];
  revertedMovedFiles: MovedFileItem[];
  auditMarkdown: string;
}

const PABLO_DATA_DIR = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'pablo')
  : path.join(homedir(), '.local', 'share', 'pablo');
const BACKUPS_DIR = path.join(PABLO_DATA_DIR, 'backups');

export function getBackupsDir(): string {
  if (!existsSync(BACKUPS_DIR)) {
    mkdirSync(BACKUPS_DIR, { recursive: true });
  }
  return BACKUPS_DIR;
}

/**
 * Returns a collision-safe path within the session backup directory.
 * Preserves the file hierarchy under sessionPath/files/..., handling Windows drive letters and Unix paths.
 */
export function getBackupStoragePath(sessionPath: string, originalPath: string): { backupPath: string; backupFileName: string } {
  const normalized = originalPath.replace(/\\/g, '/');
  let relativeSafePath = normalized;
  const driveMatch = normalized.match(/^([a-zA-Z]):\/(.*)$/);
  if (driveMatch) {
    relativeSafePath = `drive_${driveMatch[1].toUpperCase()}/${driveMatch[2]}`;
  } else {
    relativeSafePath = normalized.replace(/^\/+/, '');
  }
  const backupPath = path.join(sessionPath, 'files', path.normalize(relativeSafePath));
  const backupFileName = path.join('files', path.normalize(relativeSafePath));
  return { backupPath, backupFileName };
}

/**
 * Checks if the current process on Windows is running with elevated Administrator privileges.
 */
export function isRunningAsAdmin(): boolean {
  if (process.platform !== 'win32') return false;
  try {
    execSync('net session', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks if the current process has write access to the target path or its parent directory.
 */
export function isPathWritable(targetPath: string): boolean {
  try {
    if (existsSync(targetPath)) {
      accessSync(targetPath, constants.W_OK);
      return true;
    }
    let parent = path.dirname(targetPath);
    while (parent && !existsSync(parent)) {
      const next = path.dirname(parent);
      if (next === parent) break;
      parent = next;
    }
    if (existsSync(parent)) {
      accessSync(parent, constants.W_OK);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Safely copies a file, falling back to sudo (Linux) or checking Administrator status (Windows).
 */
export function safeCopyFile(source: string, destination: string): { success: boolean; usedSudo: boolean; error?: string } {
  const destDir = path.dirname(destination);
  if (!existsSync(destDir)) {
    try {
      mkdirSync(destDir, { recursive: true });
    } catch {
      if (process.platform === 'linux') {
        try {
          execSync(`sudo mkdir -p "${destDir}"`, { stdio: 'pipe' });
        } catch {}
      }
    }
  }

  if (isPathWritable(destination)) {
    try {
      copyFileSync(source, destination);
      return { success: true, usedSudo: false };
    } catch {
      // Fall through to platform elevation attempt
    }
  }

  // Windows elevation check
  if (process.platform === 'win32') {
    try {
      execSync(`copy /Y "${source}" "${destination}"`, { stdio: 'pipe', shell: 'cmd.exe' });
      return { success: true, usedSudo: false };
    } catch (err: any) {
      const isAdmin = isRunningAsAdmin();
      const hint = isAdmin ? '' : ' (Access Denied. Try running terminal as Administrator.)';
      return { success: false, usedSudo: false, error: `${err.message || err}${hint}` };
    }
  }

  // Linux sudo attempt
  try {
    execSync(`sudo cp "${source}" "${destination}"`, { stdio: 'pipe' });
    return { success: true, usedSudo: true };
  } catch (err: any) {
    return { success: false, usedSudo: false, error: err.message || String(err) };
  }
}

/**
 * Safely removes a file or directory, falling back to sudo (Linux) or checking Administrator status (Windows).
 */
export function safeRemoveFile(targetPath: string): { success: boolean; usedSudo: boolean; error?: string } {
  if (isPathWritable(targetPath)) {
    try {
      rmSync(targetPath, { recursive: true, force: true });
      return { success: true, usedSudo: false };
    } catch {
      // Fall through to platform elevation attempt
    }
  }

  // Windows elevation check
  if (process.platform === 'win32') {
    try {
      execSync(`del /F /Q "${targetPath}" 2>nul || rmdir /S /Q "${targetPath}" 2>nul`, { stdio: 'pipe', shell: 'cmd.exe' });
      return { success: true, usedSudo: false };
    } catch (err: any) {
      const isAdmin = isRunningAsAdmin();
      const hint = isAdmin ? '' : ' (Access Denied. Try running terminal as Administrator.)';
      return { success: false, usedSudo: false, error: `${err.message || err}${hint}` };
    }
  }

  // Linux sudo attempt
  try {
    execSync(`sudo rm -rf "${targetPath}"`, { stdio: 'pipe' });
    return { success: true, usedSudo: true };
  } catch (err: any) {
    return { success: false, usedSudo: false, error: err.message || String(err) };
  }
}

/**
 * Creates a new backup session folder and manifest.
 */
export function createBackupSession(command: string, request: string): { sessionId: string; sessionPath: string } {
  const root = getBackupsDir();
  const now = new Date();
  const dateStr = now.toISOString().replace(/[:.]/g, '-');
  const sessionId = `session_${dateStr}`;
  const sessionPath = path.join(root, sessionId);

  mkdirSync(sessionPath, { recursive: true });

  const manifest: SessionManifest = {
    sessionId,
    timestamp: now.toISOString(),
    command,
    request,
    modifiedFiles: [],
    createdFiles: [],
    movedFiles: [],
  };

  writeFileSync(path.join(sessionPath, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8');

  return { sessionId, sessionPath };
}

/**
 * Actively pre-backs up a target file before it is modified by a tool.
 * Called directly during tool execution interception in agyRunner.
 */
export function trackAndBackupFile(sessionPath: string, filePath: string): BackupItem | null {
  const resolved = resolveFilePath(filePath);
  if (!resolved) return null;

  // Ignore internal Pablo data directory and standard binaries
  if (
    resolved.startsWith(BACKUPS_DIR) ||
    resolved.startsWith('/usr/bin') ||
    resolved.startsWith('/bin') ||
    resolved.endsWith('manifest.json')
  ) {
    return null;
  }

  const manifestPath = path.join(sessionPath, 'manifest.json');
  if (!existsSync(manifestPath)) return null;

  let manifest: SessionManifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
  } catch {
    return null;
  }

  if (existsSync(resolved)) {
    const existing = manifest.modifiedFiles.find((m) => m.originalPath === resolved);
    if (existing) return existing;

    const { backupPath, backupFileName } = getBackupStoragePath(sessionPath, resolved);
    const backupDir = path.dirname(backupPath);
    if (!existsSync(backupDir)) {
      mkdirSync(backupDir, { recursive: true });
    }

    try {
      copyFileSync(resolved, backupPath);
      const item: BackupItem = {
        originalPath: resolved,
        backupPath,
        backupFileName,
        timestamp: new Date().toISOString(),
      };
      manifest.modifiedFiles.push(item);
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
      return item;
    } catch {
      // If root/protected file on Linux, try with sudo
      if (process.platform === 'linux') {
        try {
          execSync(`sudo cp "${resolved}" "${backupPath}"`, { stdio: 'pipe' });
          const uid = process.getuid ? process.getuid() : 1000;
          const gid = process.getgid ? process.getgid() : 1000;
          execSync(`sudo chown ${uid}:${gid} "${backupPath}"`, { stdio: 'pipe' });

          const item: BackupItem = {
            originalPath: resolved,
            backupPath,
            backupFileName,
            timestamp: new Date().toISOString(),
          };
          manifest.modifiedFiles.push(item);
          writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
          return item;
        } catch {
          return null;
        }
      }
      return null;
    }
  } else {
    // File does not exist yet: record as newly created file
    if (!manifest.createdFiles.includes(resolved)) {
      manifest.createdFiles.push(resolved);
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
    }
    return null;
  }
}

/**
 * Builds the full Markdown audit document describing all steps, changes, and commands.
 */
export function generateSessionAuditMarkdown(data: SessionAuditData): string {
  const modifiedList = data.modifiedFiles || [];
  const createdList = data.createdFiles || [];
  const movedList = data.movedFiles || [];
  const commandList = data.commandLog || [];

  return `# Pablo Session & Change Audit Report

- **Session ID:** \`${data.sessionId}\`
- **Timestamp:** ${new Date(data.timestamp).toLocaleString()} (${data.timestamp})
- **Task / Request:** ${data.request}
- **Command:** \`${data.command}\`
${data.model ? `- **Model:** \`${data.model}\`\n` : ''}${data.durationStr ? `- **Duration:** ${data.durationStr}\n` : ''}
---

## 1. Moved, Modified, and Created Files

### 📂 Modified Files (Backed Up)
${
  modifiedList.length > 0
    ? modifiedList
        .map(
          (m, idx) =>
            `${idx + 1}. **Original Path:** \`${m.originalPath}\`\n   - **Backup File:** \`${m.backupFileName}\`\n   - **Backup Timestamp:** ${m.timestamp}`
        )
        .join('\n\n')
    : '_No files were modified or overwritten in this session._'
}

### 📄 Created Files
${
  createdList.length > 0
    ? createdList.map((f, idx) => `${idx + 1}. \`${f}\``).join('\n')
    : '_No new files were created in this session._'
}

### 🔄 Moved or Renamed Files
${
  movedList.length > 0
    ? movedList.map((m, idx) => `${idx + 1}. \`${m.from}\` ➔ \`${m.to}\``).join('\n')
    : '_No files were moved or renamed in this session._'
}

---

## 2. Executed Commands and Outputs (Command Log)

${
  commandList.length > 0
    ? commandList
        .map((cmd, idx) => {
          const title = cmd.command ? cmd.command : `${cmd.toolName}${cmd.targetFile ? ` (${cmd.targetFile})` : ''}`;
          const duration = cmd.durationSeconds !== undefined ? ` [${cmd.durationSeconds.toFixed(2)}s]` : '';
          const statusText = cmd.status === 'ok' ? 'SUCCESS' : 'ERROR';

          let body = '';
          if (cmd.output && cmd.output.trim().length > 0) {
            body = `**Output:**\n\`\`\`\n${cmd.output.trim()}\n\`\`\``;
          } else if (cmd.error && cmd.error.trim().length > 0) {
            body = `**Error Message:**\n\`\`\`\n${cmd.error.trim()}\n\`\`\``;
          } else {
            body = '_No output produced or output was empty._';
          }

          return `#### Step ${idx + 1}: \`${title}\`${duration} (${statusText})\n- **Tool:** \`${cmd.toolName}\`\n- **Timestamp:** ${cmd.timestamp}\n${body}`;
        })
        .join('\n\n')
    : '_No commands were executed in this session._'
}

---

## 3. Actions Taken & Final Outcome Summary

${data.finalOutput && data.finalOutput.trim().length > 0 ? data.finalOutput.trim() : '_No final summary text available._'}
`;
}

/**
 * Saves or updates SESSION_AUDIT.md in the session folder and updates manifest.json.
 */
export function saveSessionAudit(sessionPath: string, auditData: Partial<SessionAuditData>): string {
  const manifestPath = path.join(sessionPath, 'manifest.json');
  const auditPath = path.join(sessionPath, 'SESSION_AUDIT.md');

  let manifest: SessionManifest = {
    sessionId: path.basename(sessionPath),
    timestamp: new Date().toISOString(),
    command: 'pablo',
    request: '',
    modifiedFiles: [],
    createdFiles: [],
  };

  if (existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    } catch {}
  }

  const fullData: SessionAuditData = {
    sessionId: auditData.sessionId || manifest.sessionId,
    timestamp: auditData.timestamp || manifest.timestamp,
    command: auditData.command || manifest.command,
    request: auditData.request || manifest.request,
    model: auditData.model,
    durationStr: auditData.durationStr,
    createdFiles: auditData.createdFiles || manifest.createdFiles || [],
    modifiedFiles: auditData.modifiedFiles || manifest.modifiedFiles || [],
    movedFiles: auditData.movedFiles || manifest.movedFiles || [],
    commandLog: auditData.commandLog || [],
    finalOutput: auditData.finalOutput,
  };

  const mdContent = generateSessionAuditMarkdown(fullData);
  writeFileSync(auditPath, mdContent, 'utf-8');

  // Update manifest with auditLogPath, files and stats
  manifest.modifiedFiles = fullData.modifiedFiles || [];
  manifest.createdFiles = fullData.createdFiles || [];
  manifest.auditLogPath = auditPath;
  manifest.movedFiles = fullData.movedFiles;
  manifest.commandLogCount = fullData.commandLog?.length || 0;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');

  return auditPath;
}

/**
 * Retrieves the session manifest and audit markdown content for a given session.
 */
export function getSessionAudit(targetSessionId?: string): { manifest: SessionManifest; auditMarkdown: string; auditPath: string } | null {
  const sessions = listBackupSessions();
  if (sessions.length === 0) return null;

  let session: SessionManifest | undefined;
  if (targetSessionId) {
    session = sessions.find((s) => s.sessionId === targetSessionId || s.sessionId.includes(targetSessionId));
  } else {
    session = sessions[0];
  }

  if (!session) return null;

  const sessionPath = path.join(getBackupsDir(), session.sessionId);
  const auditPath = session.auditLogPath || path.join(sessionPath, 'SESSION_AUDIT.md');

  let auditMarkdown = '';
  if (existsSync(auditPath)) {
    try {
      auditMarkdown = readFileSync(auditPath, 'utf-8');
    } catch {}
  } else {
    auditMarkdown = generateSessionAuditMarkdown({
      sessionId: session.sessionId,
      timestamp: session.timestamp,
      command: session.command,
      request: session.request,
      modifiedFiles: session.modifiedFiles,
      createdFiles: session.createdFiles,
      movedFiles: session.movedFiles,
    });
    try {
      writeFileSync(auditPath, auditMarkdown, 'utf-8');
    } catch {}
  }

  return { manifest: session, auditMarkdown, auditPath };
}

/**
 * Resolves raw path strings into canonical absolute paths.
 * Supports ~ (homedir) and Windows %VAR% environment variables.
 */
export function resolveFilePath(p: string): string | null {
  try {
    let clean = p.replace(/^file:\/\/\/?/, '').trim();
    if (clean.startsWith('~/') || clean.startsWith('~\\')) {
      clean = path.join(homedir(), clean.slice(2));
    }
    if (process.platform === 'win32') {
      clean = clean.replace(/%([^%]+)%/g, (_, name) => process.env[name] || `%${name}%`);
    }
    return path.resolve(clean);
  } catch {
    return null;
  }
}

/**
 * Parses the agent stdout to detect created and modified files, updating the session manifest.
 * Used as a supplemental tracker alongside tool parameter interception.
 */
export function recordSessionChanges(sessionPath: string, stdoutText: string): void {
  const manifestPath = path.join(sessionPath, 'manifest.json');
  if (!existsSync(manifestPath)) return;

  let manifest: SessionManifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
  } catch {
    return;
  }

  // Look for explicit PABLO_CHANGES blocks if emitted
  const blockMatch = stdoutText.match(/<!-- PABLO_CHANGES\s*([\s\S]*?)\s*-->/);
  if (blockMatch) {
    const lines = blockMatch[1].split('\n');
    for (const line of lines) {
      const created = line.match(/^CREATED:\s*(.+)$/i);
      if (created) {
        const p = resolveFilePath(created[1].trim());
        if (p && !manifest.createdFiles.includes(p)) manifest.createdFiles.push(p);
      }
      const modified = line.match(/^MODIFIED:\s*(.+)$/i);
      if (modified) {
        const p = resolveFilePath(modified[1].trim());
        if (p && !manifest.modifiedFiles.some((m) => m.originalPath === p)) {
          const { backupPath, backupFileName } = getBackupStoragePath(sessionPath, p);
          manifest.modifiedFiles.push({
            originalPath: p,
            backupPath,
            backupFileName,
            timestamp: new Date().toISOString(),
          });
        }
      }
    }
  }

  // Check backup directory for any physical backup copies placed by the agent
  if (existsSync(sessionPath)) {
    const checkDir = (dir: string) => {
      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          checkDir(full);
        } else if (entry.name !== 'manifest.json' && entry.name !== 'SESSION_AUDIT.md') {
          if (!manifest.modifiedFiles.some((m) => m.backupPath === full || m.backupFileName === entry.name)) {
            // Check if relative path structure can determine original file
            const rel = path.relative(sessionPath, full).replace(/\\/g, '/');
            let candidateOriginal: string | null = null;
            if (rel.startsWith('files/')) {
              const sub = rel.slice('files/'.length);
              const driveMatch = sub.match(/^drive_([a-zA-Z])\/(.*)$/);
              if (driveMatch) {
                candidateOriginal = `${driveMatch[1].toUpperCase()}:/${driveMatch[2]}`;
              } else {
                candidateOriginal = '/' + sub;
              }
            }
            if (candidateOriginal && existsSync(candidateOriginal)) {
              manifest.modifiedFiles.push({
                originalPath: candidateOriginal,
                backupPath: full,
                backupFileName: rel,
                timestamp: new Date().toISOString(),
              });
            }
          }
        }
      }
    };
    checkDir(sessionPath);
  }

  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
}

/**
 * Lists all available backup sessions sorted newest first.
 */
export function listBackupSessions(): SessionManifest[] {
  const root = getBackupsDir();
  if (!existsSync(root)) return [];

  const entries = readdirSync(root, { withFileTypes: true });
  const sessions: SessionManifest[] = [];

  for (const entry of entries) {
    if (entry.isDirectory() && entry.name.startsWith('session_')) {
      const manifestPath = path.join(root, entry.name, 'manifest.json');
      if (existsSync(manifestPath)) {
        try {
          const raw = readFileSync(manifestPath, 'utf-8');
          const data = JSON.parse(raw) as SessionManifest;
          sessions.push(data);
        } catch {
          // ignore corrupted manifest
        }
      }
    }
  }

  // Sort newest first
  return sessions.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

/**
 * Restores a specific session or the latest session.
 */
export async function restoreSession(targetSessionId?: string): Promise<RestoreResult | null> {
  const sessions = listBackupSessions();

  if (sessions.length === 0) {
    printWarning('No backup restore points found.');
    return null;
  }

  let sessionToRestore: SessionManifest | undefined;

  if (targetSessionId) {
    sessionToRestore = sessions.find((s) => s.sessionId === targetSessionId || s.sessionId.includes(targetSessionId));
    if (!sessionToRestore) {
      printError(`Backup session '${targetSessionId}' not found.`);
      return null;
    }
  } else {
    sessionToRestore = sessions[0];
  }

  printSection('Pablo Rollback / Undo');
  console.log(chalk.bold('Target Session: ') + chalk.cyan(sessionToRestore.sessionId));
  console.log(chalk.bold('Action: ') + chalk.white(sessionToRestore.request));
  console.log(chalk.bold('Created At: ') + chalk.gray(new Date(sessionToRestore.timestamp).toLocaleString()));

  const sessionPath = path.join(getBackupsDir(), sessionToRestore.sessionId);
  const manifestPath = path.join(sessionPath, 'manifest.json');

  let manifest = sessionToRestore;
  if (existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    } catch {}
  }

  const modifiedList = manifest.modifiedFiles || [];
  const createdList = manifest.createdFiles || [];
  const movedList = manifest.movedFiles || [];

  const restoredFiles: string[] = [];
  const removedFiles: string[] = [];
  const revertedMovedFiles: MovedFileItem[] = [];
  let hasDesktopChanges = false;

  // 1. Remove newly created files
  if (createdList.length > 0) {
    console.log(`\n${chalk.bold('Removing newly created files:')}`);
    for (const filePath of createdList) {
      if (existsSync(filePath)) {
        const removeRes = safeRemoveFile(filePath);
        if (removeRes.success) {
          const sudoTag = removeRes.usedSudo ? chalk.yellow(' (sudo)') : '';
          console.log(`  ${chalk.red('[DELETED]')} Removed: ${chalk.cyan(filePath)}${sudoTag}`);
          removedFiles.push(filePath);
          if (filePath.includes('.desktop') || filePath.includes('.lnk') || filePath.includes('icons')) {
            hasDesktopChanges = true;
          }
        } else {
          console.log(`  ${chalk.yellow('[WARN]')} Could not delete ${filePath}: ${removeRes.error}`);
        }
      }
    }
  }

  // 2. Restore modified files from backups
  if (modifiedList.length > 0) {
    console.log(`\n${chalk.bold('Restoring modified files:')}`);
    for (const item of modifiedList) {
      // Candidate backup paths supporting Windows drive structure, relative subpaths, and flat backups
      const { backupPath } = getBackupStoragePath(sessionPath, item.originalPath);
      const candidateBackups = [
        item.backupPath,
        backupPath,
        path.join(sessionPath, item.backupFileName),
        path.join(sessionPath, 'files', item.originalPath.replace(/^(\/|[a-zA-Z]:[/\\])/, '')),
        path.join(sessionPath, path.basename(item.originalPath)),
      ].filter(Boolean);

      const sourceBackup = candidateBackups.find((p) => p && existsSync(p));

      if (sourceBackup) {
        const copyRes = safeCopyFile(sourceBackup, item.originalPath);
        if (copyRes.success) {
          const sudoTag = copyRes.usedSudo ? chalk.yellow(' (sudo)') : '';
          console.log(`  ${chalk.green('[OK]')} Restored: ${chalk.cyan(item.originalPath)}${sudoTag}`);
          restoredFiles.push(item.originalPath);
          if (item.originalPath.includes('.desktop') || item.originalPath.includes('.lnk') || item.originalPath.includes('icons')) {
            hasDesktopChanges = true;
          }
        } else {
          console.log(`  ${chalk.red('[ERROR]')} Failed to restore ${item.originalPath}: ${copyRes.error}`);
        }
      } else {
        console.log(`  ${chalk.yellow('[WARN]')} Backup copy not found for: ${chalk.cyan(item.originalPath)}`);
      }
    }
  }

  // 3. Revert moved files
  if (movedList.length > 0) {
    console.log(`\n${chalk.bold('Reverting moved files:')}`);
    for (const item of movedList) {
      if (existsSync(item.to) && !existsSync(item.from)) {
        const moveRes = safeCopyFile(item.to, item.from);
        if (moveRes.success) {
          safeRemoveFile(item.to);
          const sudoTag = moveRes.usedSudo ? chalk.yellow(' (sudo)') : '';
          console.log(`  ${chalk.green('[OK]')} Moved back: ${chalk.cyan(item.to)} ➔ ${chalk.cyan(item.from)}${sudoTag}`);
          revertedMovedFiles.push(item);
        } else {
          console.log(`  ${chalk.yellow('[WARN]')} Could not move back ${item.to}: ${moveRes.error}`);
        }
      }
    }
  }

  // 4. Post-rollback triggers (desktop database refresh on Linux, icon refresh on Windows)
  if (hasDesktopChanges) {
    if (process.platform === 'linux') {
      try {
        execSync('update-desktop-database ~/.local/share/applications 2>/dev/null || true');
        execSync('gtk-update-icon-cache -f -t ~/.local/share/icons 2>/dev/null || true');
        console.log(`\n  ${chalk.blue('[INFO]')} Refreshed desktop application database and icon caches.`);
      } catch {}
    } else if (process.platform === 'win32') {
      try {
        execSync('ie4uinit.exe -show 2>nul || true');
        console.log(`\n  ${chalk.blue('[INFO]')} Refreshed Windows shell icon cache.`);
      } catch {}
    }
  }

  const totalOps = restoredFiles.length + removedFiles.length + revertedMovedFiles.length;
  if (totalOps > 0) {
    printSuccess(
      `File rollback complete: ${removedFiles.length} created file(s) removed, ${restoredFiles.length} modified file(s) restored, ${revertedMovedFiles.length} moved file(s) reverted.`
    );
  } else {
    printInfo('All files were already in their original states.');
  }

  // Retrieve audit markdown
  const auditData = getSessionAudit(sessionToRestore.sessionId);
  const auditMarkdown = auditData?.auditMarkdown || '';

  return {
    success: true,
    sessionId: sessionToRestore.sessionId,
    request: sessionToRestore.request,
    restoredFiles,
    removedFiles,
    revertedMovedFiles,
    auditMarkdown,
  };
}
