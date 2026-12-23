'use strict';

const util = require('util');

// http-proxy 1.18.1 still copies headers with util._extend. Node prints
// DEP0060 when that function runs. Object.assign is the replacement, and
// http-proxy stores the function when it is first required.
util._extend = Object.assign;
