'use strict';

const assert = require('assert');
const logBridge = require('./logBridge');

const received = [];
const unsubscribe = logBridge.subscribe(record => received.push(record));
logBridge.emit({source: 'backend', message: 'hello'});
assert.deepStrictEqual(received, [{source: 'backend', message: 'hello'}]);

unsubscribe();
logBridge.emit({source: 'backend', message: 'ignored'});
assert.strictEqual(received.length, 1);

const stop = logBridge.subscribe(() => {
    throw new Error('subscriber failed');
});
logBridge.emit({source: 'compiler', message: 'still works'});
stop();

logBridge.setCompileProgress({running: true, ratio: 0.42, detail: 'building modules', label: 'Compiling'});
assert.deepStrictEqual(logBridge.getCompileProgress(), {
    running: true,
    ratio: 0.42,
    detail: 'building modules',
    label: 'Compiling'
});
logBridge.setCompileProgress(null);
assert.strictEqual(logBridge.getCompileProgress(), null);

console.log('logBridge tests passed');
