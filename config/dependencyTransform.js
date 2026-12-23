'use strict';

const fs = require('fs');
const path = require('path');
const swc = require('@swc/core');

const PARSER = {
  syntax: 'ecmascript',
  jsx: true,
  dynamicImport: true,
  exportDefaultFrom: true,
  exportNamespaceFrom: true,
};

// Minimum versions that can parse the syntax. Unknown browsers compile.
const FEATURE_MIN = {
  dynamicImport: {
    chrome: 63,
    edge: 79,
    firefox: 67,
    safari: 11.1,
    ios_saf: 11.3,
    samsung: 8.2,
    and_chr: 63,
    and_ff: 67,
    opera: 50,
    op_mob: 46,
  },
  optionalChaining: {
    chrome: 80,
    edge: 80,
    firefox: 74,
    safari: 13.1,
    ios_saf: 13.4,
    samsung: 13,
    and_chr: 80,
    and_ff: 79,
    opera: 67,
    op_mob: 57,
  },
  nullish: {
    chrome: 80,
    edge: 80,
    firefox: 72,
    safari: 13.1,
    ios_saf: 13.4,
    samsung: 13,
    and_chr: 80,
    and_ff: 79,
    opera: 67,
    op_mob: 57,
  },
  logicalAssign: {
    chrome: 85,
    edge: 85,
    firefox: 79,
    safari: 14,
    ios_saf: 14,
    samsung: 14,
    and_chr: 85,
    and_ff: 79,
    opera: 71,
    op_mob: 60,
  },
  classFields: {
    chrome: 72,
    edge: 79,
    firefox: 69,
    safari: 14.1,
    ios_saf: 14.5,
    samsung: 11.1,
    and_chr: 72,
    and_ff: 79,
    opera: 60,
    op_mob: 51,
  },
  privateMembers: {
    chrome: 74,
    edge: 79,
    firefox: 90,
    safari: 14.1,
    ios_saf: 14.5,
    samsung: 11.1,
    and_chr: 74,
    and_ff: 90,
    opera: 62,
    op_mob: 53,
  },
  staticBlock: {
    chrome: 94,
    edge: 94,
    firefox: 93,
    safari: 16.4,
    ios_saf: 16.4,
    samsung: 17,
    and_chr: 94,
    and_ff: 93,
    opera: 80,
    op_mob: 64,
  },
  topLevelAwait: {
    chrome: 89,
    edge: 89,
    firefox: 89,
    safari: 15,
    ios_saf: 15,
    samsung: 15,
    and_chr: 89,
    and_ff: 89,
    opera: 75,
    op_mob: 63,
  },
};

const LOGICAL_ASSIGN = new Set(['??=', '&&=', '||=']);

function parseTarget(entry) {
  const parts = String(entry).trim().split(/\s+/);
  return {
    name: parts[0],
    version: parseFloat(String(parts[1] || '0').split('-')[0]),
  };
}

function targetsNeed(targets, feature) {
  const minimums = FEATURE_MIN[feature];
  return (targets || []).some(entry => {
    const target = parseTarget(entry);
    const minimum = minimums[target.name];
    if (minimum == null || Number.isNaN(target.version)) {
      return true;
    }
    return target.version < minimum;
  });
}

function walk(node, visit, insideFunction) {
  if (!node || typeof node !== 'object') {
    return;
  }
  if (node.type) {
    visit(node, insideFunction);
  }
  const nextInside =
    insideFunction ||
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression' ||
    node.type === 'ClassMethod' ||
    node.type === 'PrivateMethod' ||
    node.type === 'Constructor';
  Object.keys(node).forEach(key => {
    const value = node[key];
    if (Array.isArray(value)) {
      value.forEach(child => walk(child, visit, nextInside));
    } else if (value && typeof value === 'object') {
      walk(value, visit, nextInside);
    }
  });
}

function sourceNeedsTransform(source, targets) {
  const ast = swc.parseSync(source, PARSER);
  let needsTransform = false;
  walk(
    ast,
    (node, insideFunction) => {
      if (needsTransform) {
        return;
      }
      switch (node.type) {
        case 'JSXElement':
        case 'JSXFragment':
        case 'Decorator':
          needsTransform = true;
          break;
        case 'Import':
          needsTransform = targetsNeed(targets, 'dynamicImport');
          break;
        case 'OptionalChainingExpression':
          needsTransform = targetsNeed(targets, 'optionalChaining');
          break;
        case 'BinaryExpression':
          needsTransform =
            node.operator === '??' && targetsNeed(targets, 'nullish');
          break;
        case 'AssignmentExpression':
          needsTransform =
            LOGICAL_ASSIGN.has(node.operator) &&
            targetsNeed(targets, 'logicalAssign');
          break;
        case 'ClassProperty':
          needsTransform = targetsNeed(targets, 'classFields');
          break;
        case 'PrivateProperty':
        case 'PrivateMethod':
        case 'PrivateName':
          needsTransform = targetsNeed(targets, 'privateMembers');
          break;
        case 'StaticBlock':
          needsTransform = targetsNeed(targets, 'staticBlock');
          break;
        case 'AwaitExpression':
          needsTransform =
            !insideFunction && targetsNeed(targets, 'topLevelAwait');
          break;
        default:
          break;
      }
    },
    false
  );
  return needsTransform;
}

function readTranspilePackages(appDirectory) {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(appDirectory, 'package.json'), 'utf8')
    );
    return Array.isArray(pkg.transpileDependencies)
      ? pkg.transpileDependencies.map(String)
      : [];
  } catch (error) {
    return [];
  }
}

function matchesPackage(resourcePath, packageName) {
  const normalized = resourcePath.split(path.sep).join('/');
  return normalized.includes('/node_modules/' + packageName + '/');
}

function createDependencyTransformPredicate({ targets, appDirectory }) {
  const forceAll = process.env.TRANSPILE_DEPENDENCIES === 'true';
  const forcedPackages = readTranspilePackages(appDirectory);
  const cache = new Map();
  const targetKey = (targets || []).join(',');

  return function shouldTransformDependency(resourcePath) {
    if (forceAll) {
      return true;
    }
    if (forcedPackages.some(name => matchesPackage(resourcePath, name))) {
      return true;
    }

    let stat;
    try {
      stat = fs.statSync(resourcePath);
    } catch (error) {
      return true;
    }
    const cacheKey = resourcePath + ':' + stat.mtimeMs + ':' + stat.size + ':' + targetKey;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey);
    }

    let shouldTransform = true;
    try {
      const source = fs.readFileSync(resourcePath, 'utf8');
      shouldTransform = sourceNeedsTransform(source, targets);
    } catch (error) {
      shouldTransform = true;
    }
    cache.set(cacheKey, shouldTransform);
    return shouldTransform;
  };
}

module.exports = {
  createDependencyTransformPredicate,
  sourceNeedsTransform,
  targetsNeed,
};
