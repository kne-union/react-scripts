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

console.log('logBridge tests passed');
