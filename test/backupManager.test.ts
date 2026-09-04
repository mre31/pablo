import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const testRoot = mkdtempSync(path.join(tmpdir(), 'pablo-rollback-test-'));
process.env.LOCALAPPDATA = path.join(testRoot, 'local-data');

const {
  createBackupSession,
  finalizeTrackedFile,
  restoreSession,
  safeRemoveFile,
  trackAndBackupFile,
} = await import('../src/services/backupManager.js');

after(() => {
  rmSync(testRoot, { recursive: true, force: true });
});

async function waitForUniqueSessionId(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 2));
}

test('legacy or model-authored created paths are not deleted', async () => {
  const victim = path.join(testRoot, 'legacy-victim.txt');
  writeFileSync(victim, 'keep');

  const session = createBackupSession('test', 'legacy model output');
  const manifestPath = path.join(session.sessionPath, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  delete manifest.changeTrackingVersion;
  manifest.createdFiles = [victim];
  writeFileSync(manifestPath, JSON.stringify(manifest));

  await restoreSession(session.sessionId);
  assert.equal(readFileSync(victim, 'utf8'), 'keep');
});

test('a runtime-observed unchanged created file is removed', async () => {
  await waitForUniqueSessionId();
  const session = createBackupSession('test', 'verified creation');
  const createdFile = path.join(testRoot, 'created.txt');

  trackAndBackupFile(session.sessionPath, createdFile);
  writeFileSync(createdFile, 'created by session');
  finalizeTrackedFile(session.sessionPath, createdFile);

  await restoreSession(session.sessionId);
  assert.equal(existsSync(createdFile), false);
});

test('a created file changed after the session is preserved', async () => {
  await waitForUniqueSessionId();
  const session = createBackupSession('test', 'changed creation');
  const changedFile = path.join(testRoot, 'changed.txt');

  trackAndBackupFile(session.sessionPath, changedFile);
  writeFileSync(changedFile, 'session version');
  finalizeTrackedFile(session.sessionPath, changedFile);
  writeFileSync(changedFile, 'user changed this later');

  await restoreSession(session.sessionId);
  assert.equal(readFileSync(changedFile, 'utf8'), 'user changed this later');
});

test('recursive directory deletion is refused', () => {
  const directory = path.join(testRoot, 'directory-target');
  mkdirSync(directory);

  const result = safeRemoveFile(directory);
  assert.equal(result.success, false);
  assert.match(result.error || '', /directory|special file/i);
  assert.equal(existsSync(directory), true);
});

test('a backup path outside its session cannot be restored', async () => {
  await waitForUniqueSessionId();
  const destination = path.join(testRoot, 'destination.txt');
  const outsideBackup = path.join(testRoot, 'outside-backup.txt');
  writeFileSync(destination, 'original destination');
  writeFileSync(outsideBackup, 'untrusted replacement');

  const session = createBackupSession('test', 'untrusted backup path');
  const manifestPath = path.join(session.sessionPath, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.modifiedFiles = [
    {
      originalPath: destination,
      backupPath: outsideBackup,
      backupFileName: '../../outside-backup.txt',
      timestamp: new Date().toISOString(),
    },
  ];
  writeFileSync(manifestPath, JSON.stringify(manifest));

  await restoreSession(session.sessionId);
  assert.equal(readFileSync(destination, 'utf8'), 'original destination');
});
