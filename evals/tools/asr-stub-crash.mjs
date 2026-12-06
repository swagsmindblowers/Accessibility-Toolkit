// Test stand-in: ready, then dies with an error the moment it is given work.
import { parentPort } from 'node:worker_threads';
parentPort.postMessage({ type: 'ready' });
parentPort.on('message', () => { throw new Error('boom inside the worker'); });
