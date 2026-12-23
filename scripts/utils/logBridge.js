'use strict';

const listeners = new Set();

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

module.exports = {emit, subscribe};
