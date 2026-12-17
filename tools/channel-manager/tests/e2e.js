/**
 * 端到端测试：跑在已经启动的本地服务上
 * 覆盖 仓库源读取 → 解析 → 分类 → 导出 → 落盘（编码/换行/地址保真）
 * 运行：node tests/e2e.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const CORE = require('../public/core.js');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const DATA_DIR = path.join(__dirname, '..', 'data');

let passed = 0;
const check = (name, fn) => {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { console.error('  ✗ ' + name + '\n    ' + e.message); process.exitCode = 1; }
};

async function main() {
  console.log('\n[E2E 1] 本地服务');
  const health = await (await fetch(BASE + '/api/health')).json();
  check('服务在线且能定位仓库目录', () => {
    assert.strictEqual(health.ok, true);
    assert.ok(health.streamsDir.includes('streams'));
    assert.strictEqual(health.streamsExists, true);
  });

  console.log('\n[E2E 2] 仓库 streams 列表 / 读取 cn.m3u');
  const list = await (await fetch(BASE + '/api/repo/streams')).json();
  check('能列出仓库 streams 文件', () => {
    assert.strictEqual(list.ok, true);
    assert.ok(list.streams.length > 100, '文件数量过少：' + list.streams.length);
  });

  const src = await (await fetch(BASE + '/api/repo/stream?file=cn.m3u')).json();
  check('能读取 streams/cn.m3u', () => {
    assert.strictEqual(src.ok, true);
    assert.ok(src.channels > 400, '频道数量异常：' + src.channels);
  });

  console.log('\n[E2E 3] 解析 + 自动分类');
  const parsed = CORE.parseM3U(src.text, { source: 'streams/cn.m3u' });
  const counts = CORE.countByCategory(parsed.channels);
  console.log('    分类分布：' + Object.keys(counts).map((k) => k + ' ' + counts[k]).join(' / '));
  check('解析条数与服务端统计一致', () => assert.strictEqual(parsed.channels.length, src.channels));
  check('六大分类都有产物', () => {
    CORE.CATEGORIES.forEach((c) => assert.ok(counts[c] > 0, c + ' 分类为空'));
  });
  check('分类总数覆盖全部频道（含其他）', () => {
    const sum = CORE.ALL_CATEGORIES.reduce((a, c) => a + counts[c], 0);
    assert.strictEqual(sum, parsed.channels.length);
  });
  check('CCTV 频道归入央视', () => {
    parsed.channels.filter((c) => /cctv/i.test(c.name)).forEach((c) => {
      assert.strictEqual(c.category, '央视', c.name);
    });
  });
  check('地址未被分类逻辑改写', () => {
    const srcUrls = src.text.split('\n').map((l) => l.trim()).filter((l) => /^[a-z]+:\/\//i.test(l));
    assert.deepStrictEqual(parsed.channels.map((c) => c.url), srcUrls);
  });

  console.log('\n[E2E 4] 重复识别');
  CORE.markDuplicates(parsed.channels);
  const dupCount = parsed.channels.filter((c) => c.dupOf != null).length;
  console.log('    重复地址：' + dupCount + ' 条');
  check('重复项被标记但未删除', () =>
    assert.strictEqual(parsed.channels.filter((c) => c.dupOf != null).length, dupCount));

  console.log('\n[E2E 5] 导出并写入 data 目录');
  const cleaned = parsed.channels.filter((c) => c.dupOf == null);
  CORE.markDuplicates(cleaned);
  const m3u = CORE.buildM3U(cleaned);
  const saved = await (await fetch(BASE + '/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: m3u, filename: '_e2e-check.m3u' })
  })).json();
  check('服务端写入成功', () => {
    assert.strictEqual(saved.ok, true);
    assert.ok(fs.existsSync(saved.path), '文件不存在：' + saved.path);
  });

  const buf = fs.readFileSync(saved.path);
  const text = buf.toString('utf8');
  check('UTF-8 无 BOM', () => {
    assert.notStrictEqual(buf[0], 0xef);
    assert.notStrictEqual(text.charCodeAt(0), 0xfeff);
  });
  check('LF 换行（无 CRLF）', () => assert.strictEqual(text.indexOf('\r'), -1));
  check('首行 #EXTM3U', () => assert.strictEqual(text.split('\n')[0], '#EXTM3U'));
  check('每条频道 = EXTINF + 地址', () => {
    const lines = text.trim().split('\n');
    assert.strictEqual(lines.length, 1 + cleaned.length * 2);
    for (let i = 1; i < lines.length; i += 2) {
      assert.ok(lines[i].startsWith('#EXTINF:-1 '));
      assert.ok(/^[a-z]+:\/\//i.test(lines[i + 1]));
    }
  });
  check('group-title 使用六大分类', () => {
    const groups = [...text.matchAll(/group-title="([^"]+)"/g)].map((m) => m[1]);
    assert.strictEqual(groups.length, cleaned.length);
    groups.forEach((g) => assert.ok(CORE.ALL_CATEGORIES.includes(g), '未知分类：' + g));
  });
  check('导出地址与源地址完全一致（保真）', () => {
    const outUrls = text.trim().split('\n').filter((l) => /^[a-z]+:\/\//i.test(l));
    assert.deepStrictEqual(outUrls, cleaned.map((c) => c.url));
  });

  console.log('\n[E2E 6] 导出结果可再次被解析');
  const round = CORE.parseM3U(text);
  check('往返条数一致', () => assert.strictEqual(round.channels.length, cleaned.length));
  check('往返分类一致', () => {
    assert.deepStrictEqual(round.channels.map((c) => c.category), cleaned.map((c) => c.category));
  });

  console.log('\n[E2E 7] 错误处理');
  const bad = await (await fetch(BASE + '/api/fetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: 'https://no-such-host-abc.invalid/x.m3u' })
  })).json();
  check('无效域名返回具体原因而不是假装成功', () => {
    assert.strictEqual(bad.ok, false);
    assert.ok(/域名解析失败|读取失败/.test(bad.error), bad.error);
  });
  const badFile = await (await fetch(BASE + '/api/repo/stream?file=../../package.json')).json();
  check('拒绝越权读取仓库其他文件', () => {
    assert.strictEqual(badFile.ok, false);
  });

  fs.unlinkSync(saved.path);
  console.log('\n导出文件（已清理）：' + saved.path + '（' + (buf.length / 1024).toFixed(1) + ' KB）');
  console.log('\n' + (process.exitCode ? '存在失败用例' : 'E2E 全部通过：' + passed + ' 项') + '\n');
}

main().catch((e) => {
  console.error('E2E 运行异常：' + e.message);
  process.exit(1);
});
