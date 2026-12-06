// Test stand-in: says it is ready, then never answers a request.
import { parentPort } from 'node:worker_threads';
parentPort.postMessage({ type: 'ready' });
parentPort.on('message', () => {});
