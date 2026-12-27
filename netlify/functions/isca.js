'use strict';
// v10: endereços-isca na Netlify. O handler é o mesmo de api/isca.js; o adaptador faz a ponte (netlify/lib/adapter.js).
const { createHandler } = require('../lib/adapter');
exports.handler = createHandler(require('../../api/isca'), 'isca');
