'use strict';

const formatWebpackMessages = require('react-dev-utils/formatWebpackMessages');

const ESLINT_LINE = /^\s*Line\s+(\d+(?::\d+)?):\s+(.*)$/;

function stripAnsi(text) {
    return String(text).replace(/\u001B\[[0-9;]*m/g, '');
}

function parseEslint(lines) {
    const groups = [];
    lines.forEach(line => {
        const matched = line.match(ESLINT_LINE);
        if (!matched) {
            groups.push({file: line.trim(), items: [], raw: []});
            return;
        }
        if (!groups.length) {
            groups.push({file: '', items: [], raw: []});
        }
        // eslintFormatter pads columns, so the rule is split off by 2+ spaces.
        const [, text, rule] = matched[2].trim().match(/^(.*?)(?:\s{2,}(\S+))?$/);
        // The rule name is enough to look it up, long doc links only add noise.
        const shortText = rule ? text.replace(/\s*Learn more:\s*https?:\/\/\S+$/, '') : text;
        groups[groups.length - 1].items.push({loc: matched[1], text: shortText, rule: rule || ''});
    });
    return groups;
}

function parseMessage(entry, message) {
    const lines = stripAnsi(message)
        .replace(/^\[eslint\]\s*/, '')
        .split('\n')
        .map(line => line.trimEnd())
        .filter(line => line.trim() && !/^Search for the keywords to learn more/.test(line));

    if (lines.some(line => ESLINT_LINE.test(line))) {
        return parseEslint(lines);
    }
    // Everything else (code frames, module errors) keeps its own indentation.
    const moduleName = entry.moduleName ? entry.moduleName.split('!').pop().replace(/^\.\//, '') : '';
    const file = moduleName && entry.loc ? `${moduleName}:${entry.loc}` : moduleName;
    return [{file, items: [], raw: lines}];
}

function parseEntries(entries) {
    return entries.reduce((groups, {entry, message}) => groups.concat(parseMessage(entry, message)), []);
}

function count(groups) {
    return groups.reduce((sum, group) => sum + (group.items.length || 1), 0);
}

function format(entries) {
    return entries.map(entry => ({
        entry, message: formatWebpackMessages({errors: [entry], warnings: []}).errors[0],
    }));
}

// Turns `stats.toJson({all: false, errors: true, warnings: true})` into groups.
function collectDiagnostics({errors = [], warnings = []}) {
    let formattedErrors = format(errors);
    const syntaxErrors = formattedErrors.filter(({message}) => message.includes('Syntax error:'));
    if (syntaxErrors.length) {
        formattedErrors = syntaxErrors;
    }
    // Only the first error is shown. Others are often caused by the same problem.
    const errorGroups = parseEntries(formattedErrors.slice(0, 1));
    const warningGroups = parseEntries(format(warnings));
    return {
        errors: errorGroups,
        hiddenErrors: Math.max(0, formattedErrors.length - 1),
        warnings: warningGroups,
        warningCount: count(warningGroups),
    };
}

module.exports = {collectDiagnostics, count};
