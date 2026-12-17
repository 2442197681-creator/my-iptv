/** 用核心库合并两个示例源并导出，供接口测试复用 */
'use strict';
const fs = require('fs');
const path = require('path');
const CORE = require('../public/core.js');

const root = path.join(__dirname, '..');
const readFile = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const a = CORE.parseM3U(readFile('public/samples/demo-local.m3u'), { source: 'demo-local.m3u' });
const b = CORE.parseM3U(readFile('public/samples/demo-extra.m3u'), { source: 'demo-extra.m3u' });
const all = a.channels.concat(b.channels);
CORE.markDuplicates(all);
process.stdout.write(CORE.buildM3U(all));
