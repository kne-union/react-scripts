'use strict';

const listeners = new Set();
let compileProgress = null;

function setCompileProgress(next) {
    compileProgress = next ? {
        running: Boolean(next.running),
        ratio: Number(next.ratio) || 0,
        detail: next.detail ? String(next.detail) : '',
        label: next.label ? String(next.label) : 'Compiling'
    } : null;
}

function getCompileProgress() {
    return compileProgress;
}

function emit(record) {
    listeners.forEach(listener => {
        try {
            listener(record);
        } catch (err) {
            // A subscriber must not break the CLI console.
        }
    });
}

function subscribe(listener) {
    if (typeof listener !== 'function') {
        return () => {};
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
}

module.exports = {emit, subscribe, setCompileProgress, getCompileProgress};
