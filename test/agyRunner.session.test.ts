import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PabloTUI } from '../src/ui/tui.js';

const root = mkdtempSync(path.join(tmpdir(), 'pablo-runner-test-'));
const originalPath = process.env.PATH;
const originalData = process.env.LOCALAPPDATA;
process.env.LOCALAPPDATA = path.join(root, 'data');
process.env.PATH = `${root}${path.delimiter}${originalPath}`;

// The fixture only emits stream events; reported shell commands are never executed.
writeFileSync(path.join(root, 'agy'), `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const turns = JSON.parse(fs.readFileSync(path.join(root, 'turns.json'), 'utf8'));
const turn = turns.shift();
fs.writeFileSync(path.join(root, 'turns.json'), JSON.stringify(turns));
for (const event of turn.events || []) {
  fs.writeSync(1, JSON.stringify(event) + '\\n');
}
if (turn.signal) process.kill(process.pid, turn.signal);
else process.exit(turn.code || 0);
`, { mode: 0o755 });

const { runAgy } = await import('../src/services/agyRunner.js');
const { createBackupSession } = await import('../src/services/backupManager.js');

after(() => {
  if (originalPath === undefined) delete process.env.PATH;
  else process.env.PATH = originalPath;
  if (originalData === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = originalData;
  rmSync(root, { recursive: true, force: true });
});

interface Turn {
  code?: number;
  signal?: string;
  events?: object[];
}

function fixture(turns: Turn[]): void {
  writeFileSync(path.join(root, 'turns.json'), JSON.stringify(turns));
}

function result(status?: string, response = 'Fixture response'): object {
  return { event: 'result', result: { status, response } };
}

function command(commandLine: string): object {
  return {
    event: 'step_update',
    step_update: {
      step_type: 'tool', state: 'DONE', tool_name: 'run_command',
      tool_info: { parameters: { CommandLine: commandLine }, output: 'Fixture output' },
    },
  };
}

function setTTY(value: boolean): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
  Object.defineProperty(process.stdout, 'isTTY', { value, configurable: true });
  return () => {
    if (descriptor) Object.defineProperty(process.stdout, 'isTTY', descriptor);
    else delete process.stdout.isTTY;
  };
}

const unixOnly = { skip: process.platform === 'win32' ? 'Fixture uses a Unix executable' : false };

for (const scenario of [
  { name: 'nonzero exit with error text', code: 7, status: 'ERROR', expected: 7 },
  { name: 'nonzero exit overrides SUCCESS result', code: 7, status: 'SUCCESS', expected: 7 },
  { name: 'ERROR result overrides zero exit', code: 0, status: 'ERROR', expected: 1 },
  { name: 'successful result and zero exit', code: 0, status: 'SUCCESS', expected: 0 },
  { name: 'zero exit without a structured status', code: 0, status: undefined, expected: 0 },
  { name: 'signal termination with response text', signal: 'SIGTERM', status: 'SUCCESS', expected: 143 },
]) {
  test(scenario.name, unixOnly, async (t) => {
    const restoreTTY = setTTY(false);
    t.after(restoreTTY);
    const lines: string[] = [];
    t.mock.method(console, 'log', (...args: unknown[]) => lines.push(args.join(' ')));
    fixture([{ ...scenario, events: [result(scenario.status)] }]);

    const code = await runAgy({ prompt: 'Fixture request', taskMode: 'ask' });
    assert.equal(code, scenario.expected);
    assert.equal(lines.join('\n').includes('Pablo completed the task.'), scenario.expected === 0);
  });
}

test('choice and follow-up turns persist all commands and reports before waiting for input', unixOnly, async (t) => {
  const restoreTTY = setTTY(true);
  t.after(restoreTTY);
  t.mock.method(console, 'log', () => {});
  const session = createBackupSession('pablo fix', 'Original repair');
  const auditPath = path.join(session.sessionPath, 'SESSION_AUDIT.md');
  const manifestPath = path.join(session.sessionPath, 'manifest.json');
  const choice = '```pablo-choice\n{"question":"Choose a fix","options":["A","B"]}\n```';
  fixture([
    { events: [command('mv /tmp/fixture-from /tmp/fixture-to'), result('SUCCESS', choice)] },
    { events: [command('fixture-second-command'), result('SUCCESS', 'Second turn report')] },
    { code: 9, events: [command('fixture-third-command'), result('ERROR', 'Third turn failed')] },
  ]);

  let choices = 0;
  let results = 0;
  const ui = {
    setStatus() {}, toolFinished() {}, setTokenStats() {}, stop() {},
    async promptChoice() {
      choices++;
      assert.match(readFileSync(auditPath, 'utf8'), /mv \/tmp\/fixture-from/);
      assert.equal(JSON.parse(readFileSync(manifestPath, 'utf8')).commandLogCount, 1);
      return 'A';
    },
    async showResult(text: string, success: boolean) {
      results++;
      const audit = readFileSync(auditPath, 'utf8');
      assert.match(audit, /mv \/tmp\/fixture-from/);
      assert.match(audit, /fixture-second-command/);
      assert.match(audit, /Second turn report/);
      if (results === 1) {
        assert.equal(success, true);
        return { action: 'followup', followupText: 'Check again' };
      }
      assert.equal(success, false);
      assert.match(text, /exit code 9/);
      assert.match(audit, /Third turn failed/);
      return { action: 'exit' };
    },
  } as unknown as PabloTUI;

  const code = await runAgy({
    prompt: 'Original repair', taskTitle: 'Original repair', taskMode: 'fix',
    sessionPath: session.sessionPath, existingTui: ui,
  });
  assert.equal(code, 9);
  assert.equal(choices, 1);
  assert.equal(results, 2);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.commandLogCount, 3);
  assert.deepEqual(manifest.movedFiles, [{ from: '/tmp/fixture-from', to: '/tmp/fixture-to' }]);
  const audit = readFileSync(auditPath, 'utf8');
  assert.equal((audit.match(/#### Step /g) || []).length, 3);
  assert.match(audit, /Task \/ Request:\*\* Original repair/);
  assert.match(audit, /Choose a fix/);
});

test('audit write failures reject the run before requesting a continuation', unixOnly, async (t) => {
  const restoreTTY = setTTY(true);
  t.after(restoreTTY);
  const invalidSession = path.join(root, 'not-a-directory');
  writeFileSync(invalidSession, 'fixture');
  fixture([{ events: [result('SUCCESS', '```pablo-choice\n{"question":"Continue?","options":["A","B"]}\n```')] }]);
  let stopped = false;
  const ui = {
    stop() { stopped = true; },
    promptChoice() { assert.fail('Must save audit before prompting'); },
  } as unknown as PabloTUI;
  await assert.rejects(runAgy({
    prompt: 'Fixture', sessionPath: invalidSession, existingTui: ui,
  }), /Could not save session audit/);
  assert.equal(stopped, true);
});
