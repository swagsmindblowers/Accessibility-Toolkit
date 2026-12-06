// Test stand-in: reports that it could not load the model.
import { parentPort } from 'node:worker_threads';
parentPort.postMessage({ type: 'failed', error: 'the model could not be loaded (test)' });
