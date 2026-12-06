import { randomUUID } from 'node:crypto';
import { renameSync, unlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_STATE_PATH = fileURLToPath(new URL('./.activity-state.json', import.meta.url));

export function createActivityState(filePath = DEFAULT_STATE_PATH) {
  function getActivityState() {
    let payload;
    try {
      payload = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') {
        return 0;
      }
      throw error;
    }

    if (!payload || (payload.event !== 0 && payload.event !== 1)) {
      throw new Error('Shared activity state contains an invalid event value');
    }
    return payload.event;
  }

  function setActivityState(event) {
    if (event !== 0 && event !== 1) {
      throw new TypeError('event must be 0 or 1');
    }

    const temporaryPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporaryPath, JSON.stringify({ event }), { flag: 'wx' });
      renameSync(temporaryPath, filePath);
    } catch (error) {
      try {
        unlinkSync(temporaryPath);
      } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') {
          throw cleanupError;
        }
      }
      throw error;
    }
  }

  return { getActivityState, setActivityState };
}

export const activityState = createActivityState();
