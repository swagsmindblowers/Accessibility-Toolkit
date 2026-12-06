// Test stand-in for the speech worker: never says anything, not even that it is ready.
import { parentPort } from 'node:worker_threads';
parentPort.on('message', () => {});
setInterval(() => {}, 1000);
