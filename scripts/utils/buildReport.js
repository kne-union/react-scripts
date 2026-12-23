'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const chalk = require('react-dev-utils/chalk');
const {print} = require('./terminalUi');

const NOTABLE_GROWTH = 50 * 1024;

function formatSize(bytes) {
    const size = Math.abs(bytes);
    if (size < 1024) {
        return `${size} B`;
    }
    return size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(2)} MB`;
}

// Same key as react-dev-utils/FileSizeReporter, whose previous sizes we read.
function removeHash(name) {
    return name
        .replace(/\\/g, '/')
        .replace(/\/?(.*)(\.[0-9a-f]+)(\.chunk)?(\.js|\.css)/, (match, p1, p2, p3, p4) => p1 + p4);
}

function readAssets(stats, {root, sizes}, limits) {
    return stats
        .toJson({all: false, assets: true})
        .assets.filter(({name}) => /\.(js|css)$/.test(name) && !/service-worker\.js/.test(name))
        .map(({name}) => {
            const size = zlib.gzipSync(fs.readFileSync(path.join(root, name)), {level: 9}).length;
            const previous = sizes[removeHash(name)];
            const limit = path.basename(name).startsWith('main.') ? limits.main : limits.chunk;
            return {
                name, size, diff: previous === undefined ? 0 : size - previous, large: name.endsWith('.js') && size > limit,
            };
        })
        .sort((a, b) => b.size - a.size);
}

function formatDiff(diff) {
    if (!diff) {
        return '';
    }
    const text = `${diff > 0 ? '+' : '-'}${formatSize(diff)}`;
    if (diff < 0) {
        return chalk.green(text);
    }
    return diff >= NOTABLE_GROWTH ? chalk.red(text) : chalk.yellow(text);
}

function summarize(assets) {
    const size = assets.reduce((sum, asset) => sum + asset.size, 0);
    return `${assets.length} file${assets.length === 1 ? '' : 's'}, ${formatSize(size)}`;
}

function fileCount(count) {
    return `${count} file${count === 1 ? '' : 's'}`;
}

function printBuildReport({stats, previousFileSizes, limits, buildFolder, publicPath}) {
    const assets = readAssets(stats, previousFileSizes, limits);
    const rule = chalk.green('─'.repeat(56));

    print(`  ${chalk.bold.white('Files')}  ${chalk.gray('gzip, all files')}`);
    print(`  ${rule}`);
    assets.forEach(({name, size, diff, large}) => {
        const sizeText = formatSize(size).padStart(9);
        const folder = path.posix.dirname(name);
        const file = chalk.gray(folder === '.' ? '' : `${folder}/`) + (large ? chalk.yellow.bold(path.posix.basename(name)) : chalk.cyan(path.posix.basename(name)));
        const paintedSize = large ? chalk.yellow.bold(sizeText) : chalk.white(sizeText);
        print(`  ${paintedSize}  ${file}  ${formatDiff(diff)}`.trimEnd());
    });
    print(`  ${rule}`);
    print(`  ${chalk.bold(formatSize(assets.reduce((sum, asset) => sum + asset.size, 0)).padStart(9))}  ${chalk.gray(fileCount(assets.length))}`);
    print();

    const largeCount = assets.filter(asset => asset.large).length;
    if (largeCount) {
        print(chalk.yellow.bold(`  ⚠  ${largeCount} file${largeCount > 1 ? 's' : ''} above the recommended size`) + chalk.yellow(`  main ${formatSize(limits.main)}, chunk ${formatSize(limits.chunk)}`));
        print();
    }

    const info = (name, value) => print(`  ${chalk.bold(name.padEnd(8))} ${value}`);
    info('Output', chalk.cyan(`${buildFolder}/`));
    info('Base', chalk.cyan(publicPath || '/'));
    info('JS', chalk.white(summarize(assets.filter(({name}) => name.endsWith('.js')))));
    info('CSS', chalk.white(summarize(assets.filter(({name}) => name.endsWith('.css')))));
    print();
}

module.exports = printBuildReport;
