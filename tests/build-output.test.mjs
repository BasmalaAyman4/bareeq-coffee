import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBuildOutput } from '../scripts/build-output.mjs';

function fixture(t) {
  const temp = path.resolve(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'bareeq-build-test-'));
  t.after(() => {
    assert.equal(path.dirname(root), temp);
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function writeBuild(output, name) {
  fs.mkdirSync(path.join(output.directory, 'ritual'), { recursive: true });
  fs.writeFileSync(path.join(output.directory, 'ritual', 'ritual.js'), name);
  fs.writeFileSync(path.join(output.directory, 'index.html'), name);
}

test('failed compilation leaves the last successful website untouched', async (t) => {
  const root = fixture(t);
  const first = createBuildOutput(root);
  writeBuild(first, 'previous');
  await first.publish();
  first.cleanup();
  const failed = createBuildOutput(root);
  writeBuild(failed, 'incomplete');
  failed.cleanup();
  assert.equal(
    fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8'),
    'previous',
  );
});

test('failed publication restores the previous complete website', async (t) => {
  const root = fixture(t);
  const previous = createBuildOutput(root);
  writeBuild(previous, 'previous');
  await previous.publish();
  previous.cleanup();
  const broken = createBuildOutput(root);
  // Simulate an interrupted staging operation without touching live output.
  fs.rmdirSync(broken.directory);
  await assert.rejects(broken.publish(), { code: 'ENOENT' });
  broken.cleanup();
  assert.equal(
    fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8'),
    'previous',
  );
});

test('overlapping builds publish complete matching files without deleting the other staging directory', async (t) => {
  const root = fixture(t);
  const first = createBuildOutput(root);
  const second = createBuildOutput(root);
  assert.notEqual(first.directory, second.directory);
  writeBuild(first, 'first');
  writeBuild(second, 'second');
  await Promise.all([first.publish(), second.publish()]);
  first.cleanup();
  second.cleanup();
  const dist = path.join(root, 'dist');
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  assert.equal(
    fs.readFileSync(path.join(dist, 'ritual', 'ritual.js'), 'utf8'),
    html,
  );
  assert.ok(['first', 'second'].includes(html));
  assert.deepEqual(fs.readdirSync(path.join(root, 'work')), []);
});
