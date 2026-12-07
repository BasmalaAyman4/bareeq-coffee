import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Isolate every build, including builds started by different dev processes.
export function createBuildOutput(root) {
  root = path.resolve(root);
  const work = path.join(root, 'work');
  fs.mkdirSync(work, { recursive: true });
  const workspace = fs.mkdtempSync(path.join(work, 'build-'));
  const directory = path.join(workspace, 'dist');
  const destination = path.join(root, 'dist');
  const backup = path.join(workspace, 'previous-dist');
  const lock = path.join(work, 'dist-publish.lock');
  let preserveBackup = false;
  fs.mkdirSync(directory);

  async function rename(from, to) {
    // Windows can temporarily hold a file open while the dev server reads it.
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(from, to);
        return;
      } catch (error) {
        if (attempt >= 20 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code))
          throw error;
        await delay(100);
      }
    }
  }

  async function publish() {
    // Only publication is serialized. The expensive compilation and copying
    // do not hold the lock or modify the last successful website.
    let handle;
    const deadline = Date.now() + 30_000;
    while (handle === undefined) {
      try {
        handle = fs.openSync(lock, 'wx');
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (Date.now() >= deadline)
          throw new Error(
            'Another build is publishing. If all builds have stopped, remove work/dist-publish.lock and retry.',
          );
        await delay(100);
      }
    }
    try {
      let backedUp = false;
      try {
        await rename(destination, backup);
        backedUp = true;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      try {
        await rename(directory, destination);
      } catch (error) {
        if (backedUp) {
          try {
            await rename(backup, destination);
          } catch (restoreError) {
            preserveBackup = true;
            throw new AggregateError(
              [error, restoreError],
              'Build publication failed; previous output preserved at ' +
                backup,
            );
          }
        }
        throw error;
      }
    } finally {
      fs.closeSync(handle);
      fs.unlinkSync(lock);
    }
  }

  function cleanup() {
    if (preserveBackup) return;
    // Only remove the exact isolated workspace created above.
    if (path.dirname(workspace) !== work)
      throw new Error('Invalid build workspace');
    fs.rmSync(workspace, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100,
    });
  }

  return { directory, publish, cleanup };
}
