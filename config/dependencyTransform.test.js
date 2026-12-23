'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  createDependencyTransformPredicate,
  sourceNeedsTransform,
} = require('./dependencyTransform');

const modernTargets = ['chrome 120', 'safari 18', 'ios_saf 18.0'];
const legacyTargets = ['chrome 109', 'safari 15.6', 'ios_saf 15.6'];

assert.equal(sourceNeedsTransform('export const n = 1;\n', legacyTargets), false);
assert.equal(sourceNeedsTransform('const view = <div />;', modernTargets), true);
assert.equal(
  sourceNeedsTransform('class A { static { this.n = 1; } }\n', legacyTargets),
  true
);
assert.equal(
  sourceNeedsTransform('class A { static { this.n = 1; } }\n', modernTargets),
  false
);
assert.equal(sourceNeedsTransform('const n = value?.id ?? 1;\n', legacyTargets), false);
assert.equal(
  sourceNeedsTransform('const n = value?.id ?? 1;\n', ['chrome 70', 'safari 12']),
  true
);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dep-transform-'));
const plain = path.join(dir, 'plain.js');
const broken = path.join(dir, 'broken.js');
fs.writeFileSync(plain, 'module.exports = 1;\n');
fs.writeFileSync(broken, 'module.exports = ;\n');

const shouldTransform = createDependencyTransformPredicate({
  targets: legacyTargets,
  appDirectory: dir,
});
assert.equal(shouldTransform(plain), false);
assert.equal(shouldTransform(broken), true);

process.env.TRANSPILE_DEPENDENCIES = 'true';
const forced = createDependencyTransformPredicate({
  targets: legacyTargets,
  appDirectory: dir,
});
assert.equal(forced(plain), true);
delete process.env.TRANSPILE_DEPENDENCIES;

console.log('dependencyTransform tests passed');
