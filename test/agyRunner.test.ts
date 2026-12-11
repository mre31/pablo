import assert from 'node:assert/strict';
import { test } from 'node:test';

const { getSpawnConfig } = await import('../src/services/agyRunner.js');

test('non-Windows platforms never use a shell', () => {
  const cfg = getSpawnConfig('/usr/bin/agy', ['-p', 'a & b; $(id)'], 'linux');
  assert.equal(cfg.shell, false);
  assert.deepEqual(cfg.args, ['-p', 'a & b; $(id)']);
});

test('Windows .exe is spawned directly without a shell', () => {
  const cfg = getSpawnConfig('C:\\Program Files\\Antigravity\\agy.exe', ['-p', 'x & calc'], 'win32');
  assert.equal(cfg.shell, false);
  assert.deepEqual(cfg.args, ['-p', 'x & calc']);
});

test('Windows .cmd shim gets quoted command and arguments', () => {
  const cfg = getSpawnConfig('C:\\Users\\me\\agy.cmd', ['-p', 'say "hi" & calc\nnext'], 'win32');
  assert.equal(cfg.shell, true);
  assert.equal(cfg.command, '"C:\\Users\\me\\agy.cmd"');
  assert.equal(cfg.args[1], '"say ""hi"" & calc next"');
});
