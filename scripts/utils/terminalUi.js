'use strict';

const path = require('path');
const util = require('util');
const chalk = require('react-dev-utils/chalk');
const clearConsole = require('react-dev-utils/clearConsole');
const logBridge = require('./logBridge');

const isInteractive = Boolean(process.stdout.isTTY);

// supports-color turns colors off whenever `CI` exists, even for `CI=false`,
// which projects set to opt out of CI behavior. Turn them back on in that case.
if (
    isInteractive &&
    chalk.level === 0 &&
    /^(false|0)$/i.test(process.env.CI || '') &&
    process.env.FORCE_COLOR === undefined &&
    process.env.NO_COLOR === undefined &&
    process.env.TERM !== 'dumb'
) {
    chalk.level = 1;
}

const COLORS = {
    compiling: 'cyan',
    success: 'green',
    warning: 'yellow',
    error: 'red',
};

const MARKS = {
    success: '✔',
    warning: '⚠',
    error: '✖',
};

const SIGNATURE = {prefix: 'Powered by ', name: 'kne-union', url: 'https://github.com/kne-union'};

const STAGES = {
    setup: 'preparing', building: 'building modules', sealing: 'optimizing', emitting: 'writing files',
};

const WARNING_PREVIEW = 5;
const RESIZE_SETTLE_MS = 150;
const LOG_RENDER_MS = 50;
// How long a full progress bar stays before the result replaces it.
const COMPLETE_MS = 200;
const LOG_LIMIT = 5000;
const MAX_RIGHT_PANELS = 3;
const PROXY_CONSOLE_MARK = Symbol('proxyConsole');
const PROXY_CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'];
// Two borders, the title, and one line of content.
const MIN_PANEL_ROWS = 4;

let project = {name: '', version: '', tag: '', urls: null};
let label = '';
let startedAt = 0;
let finishedAt = 0;
let finishedElapsed = '';
let running = false;
let completed = false;
let runId = 0;
let highest = 0;
let lastDetail = STAGES.setup;
let holding = false;
let result = null;
let diagnostics = {errors: [], hiddenErrors: 0, warnings: []};
let commands = [];
let proxyLines = [];
let proxyRevision = 0;
let proxyCapture = false;
// After "Proxy error:", the next line is the system-error hint, then a blank line.
let proxyErrorTail = 0;

let inkApi = null;
let instance = null;
let resizeBound = false;
let resizeTimer = null;
let exitHandler = null;
let logTimer = null;
let clockTimer = null;
let focusedKey = null;
let shownPanels = [];
// Scroll position and wrapped text of each panel, by panel key.
const views = {};

function columns() {
    return process.stdout.columns || 80;
}

function termRows() {
    return process.stdout.rows || 24;
}

function frameWidth() {
    return Math.max(40, columns() - 1);
}

function innerWidth() {
    return Math.max(20, frameWidth() - 4);
}

function print(line = '') {
    console.log(line);
}

function setProject(next) {
    project = Object.assign({}, project, next);
}

function stripAnsi(text) {
    return String(text).replace(/\u001B\[[0-9;]*m/g, '');
}

function loadInk() {
    if (inkApi) {
        return inkApi;
    }
    const runtimeRoot = path.join(__dirname, '..', 'cli-ui', 'node_modules');
    const inkChalk = require(path.join(runtimeRoot, 'chalk'));
    // Ink colors through its own chalk. Keep colors on for a real terminal
    // unless the user explicitly disabled them.
    if (
        isInteractive &&
        inkChalk.level === 0 &&
        process.env.NO_COLOR === undefined &&
        process.env.FORCE_COLOR !== '0' &&
        process.env.TERM !== 'dumb'
    ) {
        inkChalk.level = process.env.COLORTERM ? 3 : 1;
    }
    inkApi = {
        React: require(path.join(runtimeRoot, 'react')),
        ink: require(path.join(runtimeRoot, 'ink')),
        wrapAnsi: require(path.join(runtimeRoot, 'wrap-ansi')),
    };
    return inkApi;
}

function holdScreen() {
    holding = isInteractive;
}

function stopClock() {
    clearInterval(clockTimer);
    clockTimer = null;
}

function shutdown() {
    clearTimeout(logTimer);
    logTimer = null;
    stopClock();
    if (!instance) {
        return;
    }
    try {
        instance.unmount();
    } catch (err) {
        // The terminal may already be gone.
    }
    instance = null;
}

// The terminal rewraps old frames when it is resized, so Ink erases the wrong
// number of lines and leaves pieces behind. Once resizing settles, clear the
// screen and mount again so Ink starts counting from an empty screen.
function handleResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
        if (!instance) {
            return;
        }
        if (!holding) {
            rerender();
            return;
        }
        shutdown();
        clearConsole();
        rerender();
    }, RESIZE_SETTLE_MS);
}

function rerender() {
    if (!isInteractive) {
        return;
    }
    const {React, ink} = loadInk();
    const tree = React.createElement(Screen);
    if (!instance) {
        if (!resizeBound) {
            resizeBound = true;
            process.stdout.on('resize', handleResize);
            process.on('exit', shutdown);
        }
        instance = ink.render(tree, {
            exitOnCtrlC: false,
            patchConsole: true,
        });
    } else {
        instance.rerender(tree);
    }
    installProxyConsole();
}

function commandKind({status, failed}) {
    if (failed) {
        return 'error';
    }
    return status === 'running' || status === 'done' ? 'success' : 'warning';
}

function resultKind() {
    if (running || !result) {
        return 'compiling';
    }
    return result.kind;
}

function freezeCompileTime() {
    if (finishedAt) {
        return;
    }
    finishedAt = Date.now();
    finishedElapsed = startedAt ? `${((finishedAt - startedAt) / 1000).toFixed(1)}s` : '';
}

function elapsed() {
    const seconds = finishedElapsed || (startedAt ? `${((Date.now() - startedAt) / 1000).toFixed(1)}s` : '');
    const stamp = finishedAt || Date.now();
    const time = new Date(stamp).toTimeString().slice(0, 8);
    return [seconds, time].filter(Boolean).join('   ');
}

function projectMeta() {
    return [project.version && `v${project.version}`, project.tag].filter(Boolean).join('  ');
}

function projectDirectory() {
    return process.cwd();
}

function urlEntries() {
    if (!project.urls) {
        return [];
    }
    const {localUrlForTerminal, lanUrlForTerminal} = project.urls;
    return [
        {name: 'Local', color: 'green', url: stripAnsi(localUrlForTerminal)},
        lanUrlForTerminal && {name: 'Network', color: 'magenta', url: stripAnsi(lanUrlForTerminal)},
    ].filter(Boolean);
}

function progressParts() {
    // Leave room on the right for the time spent so far.
    const width = innerWidth() - 20;
    const percent = `${Math.floor(highest * 100)}%`.padStart(4);
    const detail = lastDetail || '';
    const barWidth = Math.max(8, Math.min(30, width - label.length - percent.length - detail.length - 9));
    const filled = Math.round(highest * barWidth);
    return {percent, detail, filled: '━'.repeat(filled), rest: '─'.repeat(barWidth - filled)};
}

function diagnosticEntries(kind, groups, {hidden = 0, preview = 0} = {}) {
    const entries = [];
    let shown = 0;
    const total = groups.reduce((sum, group) => sum + (group.items.length || 1), 0);
    groups.forEach(({file, items, raw}) => {
        if (preview && shown >= preview) {
            return;
        }
        if (file) {
            entries.push({text: file, tone: 'file'});
        }
        const room = preview ? preview - shown : items.length;
        items.slice(0, room).forEach(item => {
            const rule = item.rule ? `  ${item.rule}` : '';
            entries.push({text: `${item.loc}  ${item.text}${rule}`, tone: kind});
        });
        shown += Math.min(items.length, room);
        if (raw.length && (!preview || shown < preview)) {
            raw.forEach((line, index) => entries.push({text: line, tone: index === 0 ? kind : 'muted'}));
            shown += 1;
        }
    });
    const folded = Math.max(0, total - shown);
    if (folded) {
        const noun = kind === 'error' ? 'error' : 'warning';
        entries.push({text: `${folded} more ${noun}${folded > 1 ? 's' : ''} hidden.`, tone: 'muted'});
    }
    if (hidden) {
        entries.push({text: `${hidden} more error${hidden > 1 ? 's' : ''} hidden. Fix this one first.`, tone: 'muted'});
    }
    return {entries, total};
}

// Wraps a panel's text, reusing lines that were already wrapped at this width.
function wrapEntries(view, entries, width) {
    const {wrapAnsi} = loadInk();
    const known = view.width === width ? view.wrapped : new Map();
    const wrapped = new Map();
    const lines = [];
    entries.forEach(({text, tone}) => {
        let parts = wrapped.get(text) || known.get(text);
        if (!parts) {
            parts = text.length <= width && /^[\x20-\x7E]*$/.test(text)
                ? [text]
                : wrapAnsi(text, width, {hard: true, trim: false}).split('\n');
        }
        wrapped.set(text, parts);
        parts.forEach(part => lines.push({text: part, tone}));
    });
    Object.assign(view, {width, wrapped});
    return lines;
}

function commandPanel(command) {
    return {
        key: `command:${command.name}`,
        title: command.name,
        status: command.status,
        kind: commandKind(command),
        source: command.revision,
        entries: () => (command.lines.length ? command.lines : ['Waiting for output']).map(text => ({text, tone: 'log'})),
        follow: true,
    };
}

function diagnosticPanel(kind, groups, options) {
    return {
        key: kind,
        title: kind === 'error' ? 'Errors' : 'Warnings',
        status: '',
        kind,
        source: groups,
        entries: () => diagnosticEntries(kind, groups, options).entries,
        total: diagnosticEntries(kind, groups, options).total,
        follow: false,
    };
}

function proxyPanel() {
    return {
        key: 'proxy',
        title: 'Proxy',
        status: '',
        kind: 'compiling',
        source: proxyRevision,
        entries: () => proxyLines.map(text => ({text, tone: 'log'})),
        follow: true,
    };
}

// Existing panels in priority order. The first one goes left, the rest right.
// Proxy stays last, so it is the first panel dropped when the screen is full.
function panelQueue() {
    const visible = commands.filter(({hidden}) => !hidden);
    const {errors, hiddenErrors, warnings} = diagnostics;
    return [
        ...visible.filter(({main}) => main).map(commandPanel),
        ...(errors.length ? [diagnosticPanel('error', errors, {hidden: hiddenErrors})] : []),
        ...(warnings.length ? [diagnosticPanel('warning', warnings)] : []),
        ...visible.filter(({main}) => !main).map(commandPanel),
        ...(proxyLines.length ? [proxyPanel()] : []),
    ];
}

function listPanels() {
    return panelQueue().map(({title}) => title);
}

function scheduleLogRender() {
    // Commands and the proxy can print many lines at once. Draw them together.
    if (holding && !logTimer) {
        logTimer = setTimeout(() => {
            logTimer = null;
            rerender();
        }, LOG_RENDER_MS);
    }
}

function pushProxy(text) {
    const line = String(text).replace(/\t/g, '  ').replace(/\r/g, '');
    if (!line) {
        return;
    }
    proxyLines.push(line);
    if (proxyLines.length > LOG_LIMIT) {
        proxyLines.shift();
    }
    proxyRevision += 1;
    // The CLI panel swallows these lines, so the web terminal only sees them here.
    logBridge.emit({
        time: new Date().toISOString(),
        source: 'backend',
        level: stripAnsi(line).includes('Proxy error:') ? 'error' : 'log',
        message: line,
        command: 'proxy'
    });
    if (!isInteractive) {
        print(`[proxy] ${line}`);
        return;
    }
    scheduleLogRender();
}

function takeProxyLine(text) {
    const value = stripAnsi(text).trim();
    // Non-interactive output is reprinted as "[proxy] ...". Leave that line alone.
    if (value.startsWith('[proxy] ')) {
        return false;
    }
    if (proxyErrorTail === 2 && value.startsWith('See https://nodejs.org/api/errors.html')) {
        proxyErrorTail = 1;
        pushProxy(text);
        return true;
    }
    if (proxyErrorTail === 1 && !value) {
        proxyErrorTail = 0;
        return true;
    }
    proxyErrorTail = 0;
    if (!value.startsWith('[HPM]') && !value.startsWith('Proxy error:')) {
        return false;
    }
    if (value.startsWith('Proxy error:')) {
        proxyErrorTail = 2;
    }
    pushProxy(text);
    return true;
}

// Ink restores the console it patched, so this runs again after every mount.
function installProxyConsole() {
    if (!proxyCapture || (console.log && console.log[PROXY_CONSOLE_MARK])) {
        return;
    }
    PROXY_CONSOLE_METHODS.forEach(method => {
        const original = console[method].bind(console);
        const wrapped = (...args) => {
            if (!takeProxyLine(util.format(...args))) {
                original(...args);
            }
        };
        wrapped[PROXY_CONSOLE_MARK] = true;
        console[method] = wrapped;
    });
}

function captureProxy() {
    proxyCapture = true;
    installProxyConsole();
}

function scrollPanel(delta) {
    const panel = shownPanels.find(({key}) => key === focusedKey);
    if (!panel) {
        return;
    }
    const view = views[panel.key];
    const maxStart = Math.max(0, view.lines.length - view.budget);
    view.start = Math.max(0, Math.min(maxStart, view.start + delta));
    view.follow = panel.follow && view.start >= maxStart;
    rerender();
}

function moveFocus(step) {
    if (shownPanels.length < 2) {
        return;
    }
    const index = shownPanels.findIndex(({key}) => key === focusedKey);
    focusedKey = shownPanels[(index + step + shownPanels.length) % shownPanels.length].key;
    rerender();
}

function setExitHandler(handler) {
    exitHandler = handler;
}

function fillPanel(panel, width, rows) {
    const view = views[panel.key] || (views[panel.key] = {start: 0, follow: panel.follow});
    const budget = rows - 3;
    if (view.width !== width || view.source !== panel.source) {
        view.lines = wrapEntries(view, panel.entries(), width);
        view.source = panel.source;
    }
    const total = view.lines.length;
    const maxStart = Math.max(0, total - budget);
    view.budget = budget;
    view.start = view.follow ? maxStart : Math.min(view.start, maxStart);
    const range = total > budget ? `${view.start + 1}-${view.start + budget}/${total}` : '';
    return Object.assign(panel, {
        rows,
        focused: panel.key === focusedKey,
        meta: [panel.status, panel.total, range, range && panel.key === focusedKey && '↑↓'].filter(Boolean).join('  '),
        lines: view.lines.slice(view.start, view.start + budget),
    });
}

function layout(headerRows) {
    const frame = frameWidth();
    const bodyRows = Math.max(8, termRows() - 1) - headerRows;
    if (bodyRows < MIN_PANEL_ROWS) {
        shownPanels = [];
        return {frame, bodyRows: 0, left: null, right: []};
    }
    // Short terminals fit fewer panels on the right.
    const rightLimit = Math.min(MAX_RIGHT_PANELS, Math.floor(bodyRows / MIN_PANEL_ROWS));
    shownPanels = panelQueue().slice(0, 1 + rightLimit);
    if (!shownPanels.some(({key}) => key === focusedKey)) {
        focusedKey = shownPanels.length ? shownPanels[0].key : null;
    }
    const [left, ...right] = shownPanels;
    // Flexbox sizes the columns. This width is only for wrapping their text.
    const width = Math.max(16, (right.length ? Math.floor((frame - 1) / 2) : frame) - 4);
    if (left) {
        fillPanel(left, width, bodyRows);
    }
    right.forEach((panel, index) => {
        const extra = index < bodyRows % right.length ? 1 : 0;
        fillPanel(panel, width, Math.floor(bodyRows / right.length) + extra);
    });
    return {frame, bodyRows, left, right};
}

function handleInput(input, key) {
    if (key.ctrl && input === 'c') {
        if (exitHandler) {
            exitHandler();
        }
        return;
    }
    const focused = views[focusedKey];
    const page = focused ? focused.budget : 1;
    if (key.tab) {
        moveFocus(key.shift ? -1 : 1);
    } else if (key.upArrow) {
        scrollPanel(-1);
    } else if (key.downArrow) {
        scrollPanel(1);
    } else if (key.pageUp) {
        scrollPanel(-page);
    } else if (key.pageDown) {
        scrollPanel(page);
    }
}

function Screen() {
    const {React, ink} = loadInk();
    const h = React.createElement;
    const {Box, Text} = ink;
    ink.useInput(handleInput);
    const kind = resultKind();
    const color = COLORS[kind];
    const meta = projectMeta();
    const name = project.name || label;
    const inner = innerWidth();
    // The layout counts header rows, so none of them may wrap.
    const wrap = 'truncate';

    const signature = h(Box, {key: 'signature', flexShrink: 0},
        h(Text, {dimColor: true}, SIGNATURE.prefix),
        h(Text, {bold: true, color: 'magenta'}, SIGNATURE.name),
        h(Text, {dimColor: true}, `  ${SIGNATURE.url}`)
    );
    const titleWidth = 2 + name.length + (meta ? meta.length + 2 : 0);
    const signatureFits = titleWidth + SIGNATURE.prefix.length + SIGNATURE.name.length + SIGNATURE.url.length + 6 <= inner;
    const headerChildren = [
        h(Box, {key: 'title', justifyContent: 'space-between'},
            h(Text, {wrap},
                h(Text, {bold: true, color: kind === 'error' ? 'white' : 'black', backgroundColor: color}, ` ${name} `),
                meta ? h(Text, {dimColor: true}, `  ${meta}`) : null
            ),
            signatureFits ? signature : null
        ),
    ];
    if (!signatureFits) {
        headerChildren.push(signature);
    }
    headerChildren.push(h(Text, {key: 'divider', dimColor: true, wrap}, '─'.repeat(inner)));

    const urls = urlEntries();
    const renderUrl = (entry, padding) => h(Text, {key: entry.name, wrap},
        h(Text, {bold: true, color: entry.color}, entry.name.padEnd(padding)),
        h(Text, {color: 'cyan', underline: true}, entry.url)
    );
    const urlsWidth = urls.reduce((sum, entry) => sum + entry.name.length + 2 + entry.url.length, 0) + 4;
    if (urls.length > 1 && urlsWidth <= inner) {
        headerChildren.push(h(Box, {key: 'urls'}, urls.map((entry, index) =>
            h(Box, {key: entry.name, marginLeft: index ? 4 : 0}, renderUrl(entry, entry.name.length + 2))
        )));
    } else {
        urls.forEach(entry => headerChildren.push(renderUrl(entry, 9)));
    }
    headerChildren.push(h(Text, {key: 'directory', wrap},
        h(Text, {bold: true, color: 'cyan'}, 'Directory'.padEnd(11)),
        h(Text, {dimColor: true}, projectDirectory())
    ));
    if (running || !result) {
        const {percent, detail, filled, rest} = progressParts();
        headerChildren.push(h(Box, {key: 'progress', justifyContent: 'space-between'},
            h(Text, {wrap},
                h(Text, {bold: true, color}, `●  ${label}  `),
                h(Text, {color}, filled),
                h(Text, {dimColor: true}, rest),
                h(Text, {bold: true}, `  ${percent}`),
                h(Text, {dimColor: true}, `  ${detail}`)
            ),
            h(Box, {flexShrink: 0, marginLeft: 2}, h(Text, {dimColor: true}, elapsed()))
        ));
    } else {
        const time = elapsed();
        headerChildren.push(h(Box, {key: 'status', justifyContent: 'space-between'},
            h(Text, {bold: true, color, wrap}, `${MARKS[result.kind]}  ${result.title}`),
            time ? h(Text, {dimColor: true}, time) : null
        ));
        if (result.note) {
            headerChildren.push(h(Text, {key: 'note', dimColor: true, wrap}, result.note));
        }
    }
    commands.filter(({hidden, failed}) => hidden && failed).forEach(({name, status, lines}) => {
        [`${MARKS.error}  ${name}  ${status}`, ...lines.slice(-3)].forEach((line, index) => {
            headerChildren.push(h(Text, {key: `${name}-${index}`, color: 'red', wrap}, stripAnsi(line)));
        });
    });

    // Say how to switch panels once two of them have more lines than they show.
    const scrollable = () => shownPanels.filter(({key}) => views[key].lines.length > views[key].budget).length;
    let shown = layout(headerChildren.length + 2);
    // The hint takes one row, which can itself make a second panel scroll.
    if (scrollable() < 2 && shownPanels.length) {
        layout(headerChildren.length + 3);
    }
    if (scrollable() > 1) {
        headerChildren.push(h(Text, {key: 'keys', dimColor: true, wrap}, 'Tab/Shift+Tab  switch panel    ↑↓  PgUp/PgDn  scroll'));
    }
    shown = layout(headerChildren.length + 2);
    const {frame, bodyRows, left, right} = shown;
    const children = [
        h(Box, {
            key: 'header',
            flexDirection: 'column',
            borderStyle: 'round',
            borderColor: color,
            width: frame,
            paddingX: 1,
        }, headerChildren),
    ];

    const renderPanel = panel => {
        const panelColor = COLORS[panel.kind];
        return h(Box, {
            key: panel.key,
            flexDirection: 'column',
            borderStyle: panel.focused && right.length ? 'bold' : 'round',
            borderColor: panelColor,
            height: panel.rows,
            paddingX: 1,
        }, [
            h(Box, {key: 'head', justifyContent: 'space-between'},
                h(Text, {bold: true, color: panelColor, wrap}, panel.title),
                panel.meta ? h(Text, {dimColor: true, wrap}, panel.meta) : null
            ),
            ...panel.lines.map((line, index) => h(Text, {
                key: `line-${index}`,
                color: {file: 'cyan', warning: 'yellow', error: 'red'}[line.tone],
                dimColor: line.tone === 'muted',
                underline: line.tone === 'file',
            }, line.text || ' ')),
        ]);
    };
    const column = {flexDirection: 'column', flexGrow: 1, flexBasis: 0};

    if (left) {
        children.push(h(Box, {key: 'body', flexDirection: 'row', width: frame, height: bodyRows},
            h(Box, column, renderPanel(left)),
            right.length ? h(Box, Object.assign({marginLeft: 1}, column), right.map(renderPanel)) : null
        ));
    }

    return h(Box, {flexDirection: 'column'}, children);
}

function setCommands(next) {
    commands = next;
    if (holding) {
        rerender();
    }
}

// Called for every new output line, and without a line when the status changes.
function commandChanged(command, line) {
    command.revision += 1;
    if (!isInteractive) {
        print(`[${command.name}] ${line === undefined ? command.status : line}`);
        return;
    }
    scheduleLogRender();
}

// Replaces the errors and warnings panels. The next render shows them.
function setDiagnostics(next) {
    diagnostics = next;
}

function publishProgress() {
    logBridge.setCompileProgress({
        running,
        ratio: highest,
        detail: lastDetail,
        label: label || 'Compiling'
    });
}

function begin(nextLabel, {clear = false} = {}) {
    label = nextLabel;
    startedAt = Date.now();
    finishedAt = 0;
    finishedElapsed = '';
    running = true;
    completed = false;
    runId += 1;
    highest = 0;
    lastDetail = STAGES.setup;
    result = null;
    publishProgress();
    if (clear && isInteractive) {
        clearConsole();
    }
    if (isInteractive) {
        // Progress can pause for a while. Keep the spent time moving.
        if (holding && !clockTimer) {
            clockTimer = setInterval(rerender, 200);
        }
        rerender();
        return;
    }
    print(`${label}...`);
}

function progress(ratio, stage, ...details) {
    if (!running || completed) {
        return;
    }
    highest = Math.max(highest, Math.min(0.99, ratio));
    const modules = stage === 'building' && details.join(' ').match(/\d+\/\d+ modules/);
    lastDetail = modules ? modules[0] : STAGES[stage] || stage || 'finishing';
    publishProgress();
    if (instance) {
        rerender();
    }
}

// Fills the bar and leaves it up long enough to be drawn. Resolves to false when
// another run started in the meantime, so the caller drops its stale result.
function complete() {
    if (!isInteractive || !running) {
        return Promise.resolve(true);
    }
    const id = runId;
    completed = true;
    highest = 1;
    lastDetail = 'done';
    stopClock();
    freezeCompileTime();
    publishProgress();
    rerender();
    return new Promise(resolve => setTimeout(() => resolve(id === runId), COMPLETE_MS));
}

function end() {
    running = false;
    publishProgress();
    stopClock();
    freezeCompileTime();
    if (holding) {
        rerender();
    }
    // Build does not pin the banner. Leave the finished frame in the scrollback
    // and print the result, warnings and files under it.
}

function staticResultLines(kind, title, note) {
    const paint = chalk[COLORS[kind]];
    const meta = projectMeta();
    const time = elapsed();
    return [
        '',
        `${paint.inverse.bold(` ${project.name} `)}${meta ? chalk.dim(`  ${meta}`) : ''}`,
        `  ${chalk.dim(SIGNATURE.prefix)}${chalk.magenta.bold(SIGNATURE.name)}  ${chalk.dim(SIGNATURE.url)}`,
        ...urlEntries().map(({name, color, url}) => `  ${chalk[color].bold(name.padEnd(9))}${chalk.cyan(url)}`),
        `  ${chalk.cyan.bold('Directory'.padEnd(11))}${chalk.dim(projectDirectory())}`,
        `${paint.bold(`${MARKS[kind]} ${title}`)}${time ? chalk.dim(`   ${time}`) : ''}`,
        ...(note ? [chalk.dim(note)] : []),
        '',
    ];
}

function printResult(kind, title, note) {
    freezeCompileTime();
    result = {kind, title, note};
    if (holding) {
        rerender();
        return;
    }
    if (instance) {
        // Draw the result into the banner, then leave that frame in place.
        rerender();
        shutdown();
        print('');
        return;
    }
    staticResultLines(kind, title, note).forEach(line => print(line));
}

function printDiagnostics(kind, groups, options = {}) {
    // The interactive screen shows them in panels instead.
    if (holding || !groups.length) {
        return;
    }
    const built = diagnosticEntries(kind, groups, options);
    print(`${kind === 'error' ? 'Errors' : 'Warnings'}  ${built.total}`);
    built.entries.forEach(({text}) => print(text));
    print('');
}

module.exports = {
    setProject, begin, progress, complete, end, print, printResult, printDiagnostics,
    setCommands, commandChanged, setDiagnostics, holdScreen, setExitHandler, shutdown, WARNING_PREVIEW,
    captureProxy, listPanels,
};
