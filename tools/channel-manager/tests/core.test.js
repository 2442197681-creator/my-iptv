/**
 * 核心库自动化测试（Node 运行，不需要任何依赖）
 * 运行：node tests/core.test.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const CORE = require('../public/core.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    console.error('  ✗ ' + name + '\n    ' + err.message);
    process.exitCode = 1;
  }
}

console.log('\n[1] 解析本地 M3U');
const local = CORE.parseM3U(read('public/samples/demo-local.m3u'), { source: 'demo-local.m3u' });

check('识别 #EXTM3U 文件头', () => assert.strictEqual(local.sawHeader, true));
check('解析出 15 个频道', () => assert.strictEqual(local.channels.length, 15));
check('EXTINF 属性解析正确（tvg-id / group-title）', () => {
  const cctv1 = local.channels[0];
  assert.strictEqual(cctv1.name, 'CCTV-1 综合');
  assert.strictEqual(cctv1.tvgId, 'cctv1');
  assert.strictEqual(cctv1.group, '央视');
  assert.strictEqual(cctv1.url, 'http://example.invalid/live/cctv1/index.m3u8');
});
check('#EXTGRP 分组生效', () => {
  const jade = local.channels.find((c) => c.name === '翡翠台');
  assert.strictEqual(jade.group, '香港');
});
check('带 |User-Agent 的地址原样保留', () => {
  const lotus = local.channels.find((c) => c.name === '澳门莲花卫视');
  assert.strictEqual(lotus.url, 'http://example.invalid/live/lotus/index.m3u8|User-Agent=VLC/3.0');
});

console.log('\n[2] 自动分类');
const expect = {
  'CCTV-1 综合': '央视',
  'CCTV-5 体育': '央视',
  'CCTV-13 新闻': '央视',
  '湖南卫视': '卫视',
  '东方卫视': '卫视',
  '凤凰卫视中文台': '港澳台',
  '翡翠台': '港澳台',
  '东森新闻': '港澳台',
  '新闻综合频道': '新闻',
  '五星体育': '体育',
  '电影轮播 1': '轮播',
  '某地方综合频道': '其他',
  '澳门莲花卫视': '港澳台',
  '星空卫视': '港澳台'
};
Object.keys(expect).forEach((name) => {
  check('「' + name + '」→ ' + expect[name], () => {
    const ch = local.channels.find((c) => c.name === name);
    assert.ok(ch, '找不到频道 ' + name);
    assert.strictEqual(ch.category, expect[name]);
  });
});
check('CCTV-5 归央视而不是体育（优先级正确）', () => {
  assert.strictEqual(local.channels.find((c) => c.name === 'CCTV-5 体育').category, '央视');
});
check('无法判断的频道保留为「其他」而不是丢弃', () => {
  const other = local.channels.filter((c) => c.category === '其他');
  assert.strictEqual(other.length, 1);
  assert.strictEqual(other[0].name, '某地方综合频道');
});

console.log('\n[3] 重复识别');
CORE.markDuplicates(local.channels);
check('同一地址的第二条被标记为重复', () => {
  const dup = local.channels.filter((c) => c.dupOf != null);
  assert.strictEqual(dup.length, 1);
  assert.strictEqual(dup[0].name, '重复的 CCTV-1');
  assert.strictEqual(dup[0].dupOf, 0);
});

console.log('\n[4] 第二个文件 + 跨文件判重');
const extra = CORE.parseM3U(read('public/samples/demo-extra.m3u'), { source: 'demo-extra.m3u' });
check('第二个文件解析出 8 个频道（9 条 #EXTINF 中有 1 条缺地址）', () => assert.strictEqual(extra.channels.length, 8));
check('只有 #EXTINF 没有地址时给出提示且不崩溃', () => {
  assert.ok(extra.warnings.some((w) => w.includes('没有跟地址')), '未产生提示：' + extra.warnings.join(' | '));
});
check('无属性的频道名可正确解析', () => {
  const js = extra.channels.find((c) => c.name === '江苏卫视');
  assert.ok(js && js.category === '卫视');
});

const merged = local.channels.concat(extra.channels);
CORE.markDuplicates(merged);
check('合并后能识别跨文件重复', () => {
  const dups = merged.filter((c) => c.dupOf != null);
  assert.strictEqual(dups.length, 2);
});

console.log('\n[5] 导出标准 M3U');
const m3u = CORE.buildM3U(merged);
check('首行为 #EXTM3U', () => assert.strictEqual(m3u.split('\n')[0], '#EXTM3U'));
check('每个频道 = #EXTINF 行 + 地址行', () => {
  const lines = m3u.trim().split('\n');
  assert.strictEqual(lines.length, 1 + merged.length * 2);
  for (let i = 1; i < lines.length; i += 2) {
    assert.ok(lines[i].startsWith('#EXTINF:-1 '), '第 ' + i + ' 行不是 EXTINF');
    assert.ok(/^[a-z]+:\/\//i.test(lines[i + 1]), '第 ' + (i + 1) + ' 行不是地址');
  }
});
check('group-title 写入分类', () => {
  assert.ok(m3u.includes('group-title="央视",CCTV-1 综合'));
  assert.ok(m3u.includes('group-title="其他",某地方综合频道'));
});
check('导出不含 BOM', () => assert.notStrictEqual(m3u.charCodeAt(0), 0xfeff));
check('原始地址（含播放参数）原样保留', () => {
  assert.ok(m3u.includes('http://example.invalid/live/lotus/index.m3u8|User-Agent=VLC/3.0'));
});
check('导出的地址与导入地址一一对应', () => {
  const urls = m3u.trim().split('\n').filter((l) => /^[a-z]+:\/\//i.test(l));
  assert.deepStrictEqual(urls, merged.map((c) => c.url));
});

console.log('\n[6] 导出结果可被重新解析（往返一致）');
const again = CORE.parseM3U(m3u, { source: 'export' });
check('往返后频道数量一致', () => assert.strictEqual(again.channels.length, merged.length));
check('往返后频道名一致', () => {
  assert.deepStrictEqual(again.channels.map((c) => c.name), merged.map((c) => c.name));
});
check('往返后分类一致', () => {
  assert.deepStrictEqual(again.channels.map((c) => c.category), merged.map((c) => c.category));
});

console.log('\n[7] GitHub 地址处理');
check('blob 网页地址转 raw', () => {
  assert.strictEqual(
    CORE.githubBlobToRaw('https://github.com/me/iptv/blob/main/playlist.m3u'),
    'https://raw.githubusercontent.com/me/iptv/main/playlist.m3u'
  );
});
check('带子目录时保留完整路径', () => {
  assert.strictEqual(
    CORE.githubBlobToRaw('https://github.com/me/iptv/blob/main/streams/cn_cctv.m3u'),
    'https://raw.githubusercontent.com/me/iptv/main/streams/cn_cctv.m3u'
  );
});
check('raw 地址保持不变', () => {
  const raw = 'https://raw.githubusercontent.com/me/iptv/main/playlist.m3u';
  assert.strictEqual(CORE.githubBlobToRaw(raw), raw);
});
check('能识别 blob 网页地址', () => {
  assert.strictEqual(CORE.isGithubBlobPage('https://github.com/me/iptv/blob/main/a.m3u'), true);
  assert.strictEqual(CORE.isGithubBlobPage('https://raw.githubusercontent.com/me/iptv/main/a.m3u'), false);
});

console.log('\n[8] 容错与地址校验');
check('CRLF + BOM 不影响解析', () => {
  const text = '\uFEFF#EXTM3U\r\n#EXTINF:-1 tvg-name="A",频道A\r\nhttp://a.invalid/a.m3u8\r\n';
  const r = CORE.parseM3U(text);
  assert.strictEqual(r.channels.length, 1);
  assert.strictEqual(r.channels[0].name, '频道A');
});
check('属性值里带逗号也能取到正确频道名', () => {
  const r = CORE.parseM3U('#EXTM3U\n#EXTINF:-1 tvg-name="CCTV, 综合",CCTV-1 综合\nhttp://a.invalid/1.m3u8');
  assert.strictEqual(r.channels[0].name, 'CCTV-1 综合');
});
check('注释与空行被忽略', () => {
  const r = CORE.parseM3U('#EXTM3U\n\n# 注释\n\n#EXTINF:-1,A\nhttp://a.invalid/a.m3u8\n');
  assert.strictEqual(r.channels.length, 1);
});
check('地址格式校验（http/https/rtsp 通过，blob 网页不通过）', () => {
  assert.strictEqual(CORE.isStreamUrl('https://a.invalid/x.m3u8'), true);
  assert.strictEqual(CORE.isStreamUrl('rtsp://a.invalid/x'), true);
  assert.strictEqual(CORE.isStreamUrl('https://github.com/me/r/blob/main/a.m3u'), false);
});

console.log('\n[9] 分类计数');
const counts = CORE.countByCategory(merged);
check('六大分类 + 其他都存在且总数正确', () => {
  const sum = CORE.ALL_CATEGORIES.reduce((acc, c) => acc + counts[c], 0);
  assert.strictEqual(sum, merged.length);
  CORE.CATEGORIES.forEach((c) => assert.ok(typeof counts[c] === 'number'));
});

console.log('\n' + (process.exitCode ? '存在失败用例' : '全部通过：' + passed + ' 项') + '\n');
