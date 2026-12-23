'use strict';

const assert = require('assert');
const path = require('path');
const {spawnSync} = require('child_process');

const shim = path.join(__dirname, 'preferObjectAssign.js');
const proxyRoot = path.dirname(require.resolve('http-proxy/package.json', {paths: [path.join(__dirname, '..', '..')]}));

const result = spawnSync(process.execPath, ['-e', `
    require(${JSON.stringify(shim)});
    const common = require(${JSON.stringify(path.join(proxyRoot, 'lib/http-proxy/common.js'))});
    const outgoing = {headers: {}};
    common.setupOutgoing(
        outgoing,
        {target: 'http://127.0.0.1:9'},
        {url: '/', method: 'GET', headers: {host: 'localhost'}, connection: {remoteAddress: '127.0.0.1', remotePort: 1, localAddress: '127.0.0.1', localPort: 1}}
    );
    if (outgoing.headers.host !== 'localhost') {
        throw new Error('proxy headers were not copied');
    }
`], {encoding: 'utf8'});

assert.strictEqual(result.status, 0, result.stderr);
assert.doesNotMatch(result.stderr, /DEP0060/);
assert.doesNotMatch(result.stderr, /util\._extend/);

console.log('preferObjectAssign tests passed');
