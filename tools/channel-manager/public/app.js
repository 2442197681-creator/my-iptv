/**
 * IPTV 直播源管理台 —— 界面逻辑
 * 依赖 core.js 提供的 window.IPTVCore
 */
(function () {
  'use strict';

  var CORE = window.IPTVCore;
  var CATS = CORE.CATEGORIES;
  var OTHER = CORE.OTHER;
  var STORE_KEY = 'iptv-manager-v1';
  var CUSTOM_KEY = 'iptv-manager-custom-cats';

  // 自定义分组：用户自己新建的分类名，随浏览器缓存一起保存
  var customCats = [];
  try {
    var storedCats = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]');
    if (Array.isArray(storedCats)) {
      customCats = storedCats.filter(function (c) { return typeof c === 'string' && c; });
    }
  } catch (e) { customCats = []; }

  function saveCustomCats() {
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(customCats)); } catch (e) {}
  }

  // 固定分类 + 自定义分组 + 其他（频道里出现过的分类名也一并列出，避免丢分组）
  function allCats() {
    var out = CATS.slice();
    function push(c) {
      if (c && c !== OTHER && out.indexOf(c) < 0) out.push(c);
    }
    customCats.forEach(push);
    state.channels.forEach(function (ch) { push(ch.category); });
    out.push(OTHER);
    return out;
  }

  var CAT_COLORS = {
    央视: '#ef4444',
    卫视: '#f5b544',
    港澳台: '#22d3ee',
    海外: '#c084fc',
    新闻: '#60a5fa',
    体育: '#34d399',
    电影: '#f0abfc',
    电视剧: '#818cf8',
    动漫: '#f472b6',
    轮播: '#a3e635',
    虎牙: '#fb923c',
    斗鱼: '#fbbf24',
    YY: '#38bdf8',
    其他: '#94a3b8'
  };

  var state = {
    channels: [],
    sources: [],
    filter: '全部',
    search: '',
    selected: new Set(),
    seq: 1,
    srcSeq: 1,
    serverMode: false,
    dataDir: '',
    repoStreams: [],
    repoInfo: null
  };

  // ---------------------------------------------------------------- 工具
  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function toast(message, type) {
    var box = $('toasts');
    var node = document.createElement('div');
    node.className = 'toast ' + (type || '');
    node.textContent = message;
    box.appendChild(node);
    setTimeout(function () {
      node.style.opacity = '0';
      node.style.transition = 'opacity .25s';
      setTimeout(function () { node.remove(); }, 260);
    }, 3200);
  }

  function logLine(targetId, text, cls) {
    var box = $(targetId);
    if (!box) return;
    var line = document.createElement('div');
    if (cls) line.className = cls;
    line.textContent = text;
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  }

  function clearLog(id) { var b = $(id); if (b) b.innerHTML = ''; }

  function catColor(cat) { return CAT_COLORS[cat] || CAT_COLORS[OTHER]; }

  function categoryOptions(selected) {
    return allCats().map(function (c) {
      return '<option value="' + esc(c) + '"' + (c === selected ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
  }

  // ---------------------------------------------------------------- 持久化
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        channels: state.channels,
        sources: state.sources,
        seq: state.seq,
        srcSeq: state.srcSeq
      }));
    } catch (e) {
      toast('本地保存失败：' + e.message, 'err');
    }
  }

  function load() {
    var raw = localStorage.getItem(STORE_KEY);
    if (!raw) return;
    try {
      var data = JSON.parse(raw);
      state.channels = Array.isArray(data.channels) ? data.channels : [];
      state.sources = Array.isArray(data.sources) ? data.sources : [];
      state.seq = data.seq || (state.channels.length + 1);
      state.srcSeq = data.srcSeq || (state.sources.length + 1);
      CORE.markDuplicates(state.channels);
    } catch (e) {
      toast('读取本地缓存失败，已忽略', 'warn');
    }
  }

  // ---------------------------------------------------------------- 渲染
  function renderCategories() {
    var counts = CORE.countByCategory(state.channels);
    var total = state.channels.length;
    var list = ['全部'].concat(allCats());
    $('catList').innerHTML = list.map(function (cat) {
      var count = cat === '全部' ? total : (counts[cat] || 0);
      var active = state.filter === cat ? ' active' : '';
      var dot = cat === '全部' ? '#64748b' : catColor(cat);
      var isCustom = customCats.indexOf(cat) >= 0;
      var del = (isCustom && cat !== '全部')
        ? '<button class="cat-del" data-cat="' + esc(cat) + '" title="删除这个分组">×</button>'
        : '';
      return '' +
        '<li class="cat-item' + active + '" data-cat="' + esc(cat) + '">' +
          '<span class="cat-dot" style="background:' + dot + '"></span>' +
          '<span class="cat-name">' + esc(cat) + '</span>' +
          '<span class="cat-count">' + count + '</span>' +
          del +
        '</li>';
    }).join('');
  }

  // 批量移动下拉：固定分类 + 自定义分组
  function renderBulkOptions() {
    var sel = $('bulkCategory');
    if (!sel) return;
    var keep = sel.value;
    var cats = allCats();
    sel.innerHTML = '<option value="">移动到分类…</option>' + cats.map(function (c) {
      return '<option value="' + esc(c) + '">' + esc(c) + '</option>';
    }).join('');
    sel.value = cats.indexOf(keep) >= 0 ? keep : '';
  }

  function renderStats() {
    var dup = 0, bad = 0;
    state.channels.forEach(function (ch) {
      if (ch.dupOf != null) dup++;
      if (!CORE.isStreamUrl(ch.url)) bad++;
    });
    $('statTotal').textContent = state.channels.length;
    $('statDup').textContent = dup;
    $('statBad').textContent = bad;
    $('statSrc').textContent = state.sources.length;
  }

  function renderSources() {
    var box = $('sourceList');
    if (!state.sources.length) {
      box.innerHTML = '';
      $('sourceHint').style.display = '';
      return;
    }
    $('sourceHint').style.display = 'none';
    box.innerHTML = state.sources.map(function (s) {
      var typeLabel = s.type === 'url' ? '订阅' : (s.type === 'repo' ? '仓库' : '文件');
      return '' +
        '<li class="source-item">' +
          '<div class="source-main">' +
            '<div class="source-name" title="' + esc(s.name) + '">' + esc(s.name) + '</div>' +
            '<div class="source-meta">' + typeLabel + ' · 解析 ' + s.parsed + ' · 新增 ' + s.added +
              (s.skipped ? ' · 跳过重复 ' + s.skipped : '') + '</div>' +
          '</div>' +
          '<button class="source-remove" data-src="' + s.id + '" title="移除这个数据源的频道">×</button>' +
        '</li>';
    }).join('');
  }

  function filteredChannels() {
    var kw = state.search.trim().toLowerCase();
    return state.channels.filter(function (ch) {
      if (state.filter !== '全部' && ch.category !== state.filter) return false;
      if (!kw) return true;
      return (ch.name + ' ' + (ch.group || '') + ' ' + ch.url).toLowerCase().indexOf(kw) > -1;
    });
  }

  function rowHtml(ch, index) {
    var dup = ch.dupOf != null;
    var selected = state.selected.has(ch.id);
    var badUrl = !CORE.isStreamUrl(ch.url);
    return '' +
      '<div class="ch-row' + (dup ? ' is-dup' : '') + (selected ? ' is-selected' : '') + '" data-id="' + ch.id + '">' +
        '<input class="ch-check" type="checkbox" data-act="select"' + (selected ? ' checked' : '') + '>' +
        '<span class="ch-idx">' + (index + 1) + '</span>' +
        '<div class="ch-name-cell">' +
          '<input class="ch-name" data-act="rename" value="' + esc(ch.name) + '" title="可直接修改频道名称">' +
          (dup ? '<span class="tag-dup" title="与第 ' + (ch.dupOf + 1) + ' 项地址相同">重复</span>' : '') +
        '</div>' +
        '<select class="cat-select" data-act="recat" title="修改分类">' + categoryOptions(ch.category) + '</select>' +
        '<span class="ch-group' + (ch.group ? '' : ' is-empty') + '" title="' + esc(ch.group || '无') + '">' +
          esc(ch.group || '—') + '</span>' +
        '<div class="ch-url' + (badUrl ? ' bad' : '') + '">' +
          '<span class="ch-url-text" title="' + esc(ch.url) + '">' + esc(ch.url) + '</span>' +
          '<button class="mini" data-act="copy" title="复制原始地址">复制</button>' +
          '<button class="mini" data-act="editurl" title="手动修改地址">改</button>' +
        '</div>' +
        '<div class="ch-act">' +
          '<button class="icon-btn" data-act="delete" title="删除这条频道">×</button>' +
        '</div>' +
      '</div>';
  }

  function renderList() {
    var rows = filteredChannels();
    var hasAny = state.channels.length > 0;
    $('emptyState').classList.toggle('show', !hasAny);
    $('channelList').style.display = hasAny ? '' : 'none';

    if (!hasAny) {
      $('channelList').innerHTML = '';
      updateBulkBar();
      return;
    }

    if (!rows.length) {
      $('channelList').innerHTML =
        '<div style="padding:36px;text-align:center;color:#64748b;font-size:13px">' +
        '当前筛选条件下没有频道</div>';
    } else {
      $('channelList').innerHTML = rows.map(rowHtml).join('');
    }
    updateBulkBar();
  }

  function updateBulkBar() {
    var n = state.selected.size;
    $('bulkCount').textContent = n ? '已选 ' + n + ' 项' : '未选择';
    var visible = filteredChannels();
    var allChecked = visible.length > 0 && visible.every(function (c) { return state.selected.has(c.id); });
    var box = $('checkAll');
    if (box) {
      box.checked = allChecked;
      box.indeterminate = !allChecked && visible.some(function (c) { return state.selected.has(c.id); });
    }
  }

  function renderAll() {
    renderCategories();
    renderStats();
    renderSources();
    renderList();
    renderBulkOptions();
  }

  // ---------------------------------------------------------------- 频道操作
  function getChannel(id) {
    var n = Number(id);
    return state.channels.find(function (c) { return c.id === n; }) || null;
  }

  function removeChannel(id) {
    state.channels = state.channels.filter(function (c) { return c.id !== Number(id); });
    state.selected.delete(Number(id));
    CORE.markDuplicates(state.channels);
    save();
    renderAll();
  }

  function setCategory(ch, cat) {
    if (!ch || ch.category === cat) return;
    ch.category = cat;
    save();
    renderAll();
  }

  // ---------------------------------------------------------------- 导入
  function openModal(id) {
    $(id).classList.add('open');
    $(id).setAttribute('aria-hidden', 'false');
  }
  function closeModal(id) {
    $(id).classList.remove('open');
    $(id).setAttribute('aria-hidden', 'true');
  }

  function readFileText(file) {
    return file.arrayBuffer().then(function (buf) {
      var text;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
      } catch (e) {
        try {
          text = new TextDecoder('gb18030').decode(buf);
        } catch (e2) {
          text = new TextDecoder('utf-8').decode(buf);
        }
      }
      return text.replace(/^\uFEFF/, '');
    });
  }

  function addChannelsFromText(text, meta) {
    var result = CORE.parseM3U(text, { source: meta.name });
    if (!result.channels.length) {
      return { ok: false, parsed: 0, added: 0, skipped: 0, warnings: result.warnings,
               error: '没解析到任何频道（文件里没有 #EXTINF + 地址）' };
    }
    var autoDedup = $('autoDedup').checked;
    var existing = new Set();
    state.channels.forEach(function (c) { existing.add(CORE.normalizeForCompare(c.url)); });

    var added = 0, skipped = 0;
    result.channels.forEach(function (ch) {
      var key = CORE.normalizeForCompare(ch.url);
      if (autoDedup && existing.has(key)) { skipped++; return; }
      existing.add(key);
      ch.id = state.seq++;
      state.channels.push(ch);
      added++;
    });

    var source = {
      id: state.srcSeq++,
      name: meta.name,
      type: meta.type,
      url: meta.url || '',
      parsed: result.channels.length,
      added: added,
      skipped: skipped,
      warnings: result.warnings.length,
      time: Date.now()
    };
    state.sources.push(source);

    return { ok: true, parsed: result.channels.length, added: added, skipped: skipped,
             warnings: result.warnings, sourceId: source.id };
  }

  function reportImport(label, res) {
    if (!res.ok) {
      logLine('importLog', '✗ ' + label + '：' + res.error, 'log-err');
      return;
    }
    logLine('importLog',
      '✓ ' + label + '：解析 ' + res.parsed + ' 条，新增 ' + res.added +
      (res.skipped ? '，跳过重复 ' + res.skipped : ''),
      'log-ok');
    (res.warnings || []).slice(0, 5).forEach(function (w) {
      logLine('importLog', '  ! ' + w, 'log-warn');
    });
    if (res.warnings && res.warnings.length > 5) {
      logLine('importLog', '  … 另有 ' + (res.warnings.length - 5) + ' 条格式提示', 'log-warn');
    }
  }

  function handleFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    clearLog('importLog');
    var chain = Promise.resolve();
    var summary = { parsed: 0, added: 0 };

    list.forEach(function (file) {
      chain = chain.then(function () {
        logLine('importLog', '读取 ' + file.name + ' …');
        return readFileText(file).then(function (text) {
          var res = addChannelsFromText(text, { name: file.name, type: 'file' });
          reportImport(file.name, res);
          summary.parsed += res.parsed || 0;
          summary.added += res.added || 0;
        }).catch(function (err) {
          logLine('importLog', '✗ ' + file.name + '：' + err.message, 'log-err');
        });
      });
    });

    chain.then(function () {
      CORE.markDuplicates(state.channels);
      save();
      renderAll();
      if (summary.added > 0) {
        toast('导入完成，新增 ' + summary.added + ' 个频道', 'ok');
        setTimeout(function () { closeModal('importModal'); }, 700);
      } else {
        toast('没有新增频道，请查看导入日志', 'warn');
      }
    });
  }

  function normalizeInputUrl(raw) {
    var url = String(raw || '').trim();
    if (!url) return '';
    var converted = CORE.githubBlobToRaw(url);
    if (converted !== url) {
      logLine('importLog', '· GitHub 网页地址已转为 Raw：' + converted, 'log-warn');
    }
    return converted;
  }

  function fetchRemote(url) {
    if (state.serverMode) {
      return fetch('/api/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.ok) throw new Error(j.error || '读取失败');
        return j;
      });
    }
    // 没有本地服务时的直连兜底（受浏览器跨域策略限制）
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text().then(function (text) {
        return { ok: true, text: text, finalUrl: url, direct: true };
      });
    }).catch(function (err) {
      throw new Error('读取失败：' + err.message +
        '（浏览器直连受跨域限制，请用 py server.py 启动本地服务后重试）');
    });
  }

  function handleUrls() {
    var raw = $('urlInput').value.split(/\r?\n/);
    var urls = raw.map(function (s) { return s.trim(); }).filter(Boolean);
    if (!urls.length) {
      toast('请先粘贴订阅链接', 'warn');
      return;
    }
    clearLog('importLog');
    var summary = { added: 0 };
    var chain = Promise.resolve();

    urls.forEach(function (u) {
      chain = chain.then(function () {
        var url = normalizeInputUrl(u);
        logLine('importLog', '请求 ' + url + ' …');
        return fetchRemote(url).then(function (res) {
          var name = res.finalUrl || url;
          try {
            var path = new URL(name).pathname.split('/').filter(Boolean).pop();
            if (path) name = decodeURIComponent(path);
          } catch (e) { /* 保留原名 */ }
          var r = addChannelsFromText(res.text, { name: name, type: 'url', url: url });
          reportImport(url, r);
          summary.added += r.added || 0;
          if (res.encoding && res.encoding.indexOf('utf-8') !== 0) {
            logLine('importLog', '  · 按 ' + res.encoding + ' 解码', 'log-warn');
          }
        }).catch(function (err) {
          logLine('importLog', '✗ ' + url + '：' + err.message, 'log-err');
        });
      });
    });

    chain.then(function () {
      CORE.markDuplicates(state.channels);
      save();
      renderAll();
      if (summary.added > 0) {
        toast('读取完成，新增 ' + summary.added + ' 个频道', 'ok');
        setTimeout(function () { closeModal('importModal'); }, 700);
      } else {
        toast('没有新增频道，请看下方错误原因', 'err');
      }
    });
  }

  // ---------------------------------------------------------------- 导出
  function exportedChannels() {
    var chosen = new Set();
    Array.prototype.forEach.call(document.querySelectorAll('#exportCats input:checked'), function (box) {
      chosen.add(box.value);
    });
    return state.channels.filter(function (c) { return chosen.has(c.category); });
  }

  function buildExport() {
    var list = exportedChannels();
    if (!list.length) return null;
    return CORE.buildM3U(list);
  }

  function renderExportCats() {
    var counts = CORE.countByCategory(state.channels);
    $('exportCats').innerHTML = allCats().map(function (cat) {
      return '<label class="cat-check">' +
        '<input type="checkbox" value="' + esc(cat) + '" checked>' +
        '<span style="color:' + catColor(cat) + '">●</span>' +
        esc(cat) + ' <span style="color:#64748b">' + (counts[cat] || 0) + '</span>' +
      '</label>';
    }).join('');
    updateExportCount();
  }

  function updateExportCount() {
    $('exportCount').textContent = exportedChannels().length;
  }

  function download() {
    var text = buildExport();
    if (text == null) {
      toast('没有可导出的频道，请先勾选分类', 'warn');
      return;
    }
    var name = ($('exportName').value || 'playlist.m3u').trim();
    if (!/\.(m3u|m3u8)$/i.test(name)) name += '.m3u';

    // Blob 由 JS 字符串生成，天然是 UTF-8 且无 BOM
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    logLine('exportLog', '✓ 已生成 ' + name + '（UTF-8 无 BOM）', 'log-ok');
    toast('已下载 ' + name, 'ok');
  }

  function saveToDisk() {
    var text = buildExport();
    if (text == null) {
      toast('没有可导出的频道', 'warn');
      return;
    }
    if (!state.serverMode) {
      logLine('exportLog', '✗ 未连接本地服务，无法写入 data 目录。请用 py server.py 启动后再试。', 'log-err');
      toast('需要先启动本地服务', 'err');
      return;
    }
    var name = ($('exportName').value || 'playlist.m3u').trim();
    fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text, filename: name })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || '写入失败');
      logLine('exportLog', '✓ 已写入 ' + j.path + '（' + j.bytes + ' 字节）', 'log-ok');
      toast('已写入 data 目录，可直接提交到 GitHub', 'ok');
    }).catch(function (err) {
      logLine('exportLog', '✗ 写入失败：' + err.message, 'log-err');
      toast('写入失败：' + err.message, 'err');
    });
  }

  // ---------------------------------------------------------------- 服务检测
  function detectServer() {
    var badge = $('serverBadge');
    if (location.protocol === 'file:') {
      state.serverMode = false;
      badge.className = 'badge badge-warn';
      badge.textContent = '本地文件模式';
      badge.title = '直接双击打开的页面无法读取网络订阅、也无法写入 data 目录。请运行 py server.py。';
      return;
    }
    fetch('/api/health', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        state.serverMode = true;
        state.dataDir = j.dataDir || '';
        badge.className = 'badge badge-ok';
        badge.textContent = '本地服务已连接';
        badge.title = '数据目录：' + state.dataDir;
        state.repoInfo = j;
        loadRepoStreams();
      })
      .catch(function () {
        state.serverMode = false;
        badge.className = 'badge badge-warn';
        badge.textContent = '未连接本地服务';
        badge.title = '订阅链接读取和写入 data 目录需要本地服务，请运行 py server.py。';
      });
  }

  // ---------------------------------------------------------------- 仓库源
  function loadRepoStreams() {
    var hint = $('repoHint');
    if (!state.repoInfo) {
      if (hint) hint.textContent = '未连接本地服务，无法读取仓库 streams 目录。请用 py server.py 启动后再试。';
      return;
    }
    hint.textContent = '正在读取 …';
    fetch('/api/repo/streams', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) throw new Error(j.error || '读取失败');
        state.repoStreams = j.streams || [];
        var total = state.repoStreams.reduce(function (a, s) { return a + s.channels; }, 0);
        hint.textContent = '仓库 streams 目录：' + state.repoStreams.length +
          ' 个文件 / ' + total + ' 条频道。点「导入」即可载入并自动分类。';
        renderRepoList();
      })
      .catch(function (err) { hint.textContent = '读取失败：' + err.message; });
  }

  function renderRepoList() {
    var box = $('repoList');
    if (!box) return;
    var kw = ($('repoSearch').value || '').trim().toLowerCase();
    var list = state.repoStreams.filter(function (s) {
      return !kw || s.name.toLowerCase().indexOf(kw) > -1;
    });
    if (!list.length) {
      box.innerHTML = '<li class="repo-empty">没有匹配的文件</li>';
      return;
    }
    box.innerHTML = list.map(function (s) {
      return '<li class="repo-item">' +
        '<div class="repo-main">' +
          '<div class="repo-name">' + esc(s.name) + '</div>' +
          '<div class="repo-meta">' + s.channels + ' 条 · ' + (s.size / 1024).toFixed(1) + ' KB</div>' +
        '</div>' +
        '<button class="btn btn-sm" data-repo-file="' + esc(s.name) + '" type="button">导入</button>' +
      '</li>';
    }).join('');
  }

  function importRepoFile(name) {
    clearLog('importLog');
    logLine('importLog', '读取仓库文件 streams/' + name + ' …');
    fetch('/api/repo/stream?file=' + encodeURIComponent(name), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) throw new Error(j.error || '读取失败');
        var res = addChannelsFromText(j.text, { name: 'streams/' + name, type: 'repo' });
        reportImport('streams/' + name, res);
        CORE.markDuplicates(state.channels);
        save();
        renderAll();
        if (res.added) toast('已从仓库导入 ' + res.added + ' 个频道', 'ok');
        else toast('没有新增频道（可能已全部存在）', 'warn');
      })
      .catch(function (err) {
        logLine('importLog', '✗ ' + name + '：' + err.message, 'log-err');
        toast('导入失败：' + err.message, 'err');
      });
  }

  // ---------------------------------------------------------------- 事件绑定
  function bind() {
    $('btnImport').addEventListener('click', function () {
      clearLog('importLog');
      openModal('importModal');
    });
    $('btnEmptyImport').addEventListener('click', function () {
      clearLog('importLog');
      openModal('importModal');
    });

    document.querySelectorAll('[data-close]').forEach(function (btn) {
      btn.addEventListener('click', function () { closeModal(btn.getAttribute('data-close')); });
    });
    document.querySelectorAll('.modal').forEach(function (m) {
      m.addEventListener('click', function (e) { if (e.target === m) m.classList.remove('open'); });
    });

    // 弹窗内 tab
    document.querySelectorAll('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
        tab.classList.add('active');
        var key = tab.getAttribute('data-tab');
        document.querySelectorAll('.tab-pane').forEach(function (p) {
          p.classList.toggle('hidden', p.getAttribute('data-pane') !== key);
        });
      });
    });

    // 文件选择 / 拖拽
    $('btnPickFiles').addEventListener('click', function () { $('fileInput').click(); });
    $('fileInput').addEventListener('change', function (e) {
      handleFiles(e.target.files);
      e.target.value = '';
    });

    var dz = $('dropzone');
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('drag'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('drag'); });
    });
    dz.addEventListener('drop', function (e) {
      if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
    });

    $('btnDoImport').addEventListener('click', function () {
      if (!document.querySelector('[data-pane="url"]').classList.contains('hidden')) {
        handleUrls();
      } else if (!document.querySelector('[data-pane="repo"]').classList.contains('hidden')) {
        toast('在下方列表里点「导入」即可载入仓库文件', 'warn');
      } else {
        toast('请先把文件拖到虚线框里，或点击“选择文件”', 'warn');
      }
    });

    // 仓库源
    $('repoRefresh').addEventListener('click', loadRepoStreams);
    $('repoSearch').addEventListener('input', renderRepoList);
    $('repoList').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-repo-file]');
      if (!btn) return;
      importRepoFile(btn.getAttribute('data-repo-file'));
    });

    // 分类筛选（含自定义分组的删除）
    $('catList').addEventListener('click', function (e) {
      var del = e.target.closest('.cat-del');
      if (del) {
        e.stopPropagation();
        var name = del.getAttribute('data-cat');
        var n = state.channels.filter(function (c) { return c.category === name; }).length;
        if (!window.confirm('删除分组「' + name + '」？\n该分组下的 ' + n + ' 个频道会移回「其他」，频道本身不会被删除。')) return;
        state.channels.forEach(function (c) { if (c.category === name) c.category = OTHER; });
        customCats = customCats.filter(function (c) { return c !== name; });
        saveCustomCats();
        if (state.filter === name) state.filter = '全部';
        save();
        renderAll();
        toast('已删除分组「' + name + '」', 'ok');
        return;
      }
      var item = e.target.closest('.cat-item');
      if (!item) return;
      state.filter = item.getAttribute('data-cat');
      renderAll();
    });

    // 新建分组
    $('btnNewCat').addEventListener('click', function () {
      var name = window.prompt('新分组名称（例如：电影、少儿、地方台）：', '');
      if (name == null) return;
      name = String(name).trim();
      if (!name) { toast('名称不能为空', 'warn'); return; }
      if (name.length > 20) { toast('名称最多 20 个字', 'warn'); return; }
      if (allCats().indexOf(name) >= 0) { toast('已经有「' + name + '」这个分组了', 'warn'); return; }
      customCats.push(name);
      saveCustomCats();
      renderAll();
      toast('已新建分组「' + name + '」：勾选频道后用「移动到分类」放进去', 'ok');
    });

    // 搜索
    $('searchInput').addEventListener('input', function (e) {
      state.search = e.target.value;
      renderList();
    });

    // 列表交互（事件委托）
    var list = $('channelList');

    list.addEventListener('change', function (e) {
      var row = e.target.closest('.ch-row');
      if (!row) return;
      var id = Number(row.getAttribute('data-id'));
      var act = e.target.getAttribute('data-act');
      if (act === 'select') {
        if (e.target.checked) state.selected.add(id);
        else state.selected.delete(id);
        row.classList.toggle('is-selected', e.target.checked);
        updateBulkBar();
      } else if (act === 'recat') {
        setCategory(getChannel(id), e.target.value);
      } else if (act === 'rename') {
        var ch = getChannel(id);
        if (ch) { ch.name = e.target.value.trim() || ch.name; save(); }
      }
    });

    list.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var row = btn.closest('.ch-row');
      if (!row) return;
      var id = Number(row.getAttribute('data-id'));
      var act = btn.getAttribute('data-act');
      var ch = getChannel(id);
      if (!ch) return;

      if (act === 'copy') {
        var text = ch.url;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            toast('已复制原始地址', 'ok');
          }).catch(function () { window.prompt('手动复制地址：', text); });
        } else {
          window.prompt('手动复制地址：', text);
        }
      } else if (act === 'editurl') {
        var next = window.prompt('修改直播地址（会按你输入的原文保存）：', ch.url);
        if (next != null && next.trim() && next.trim() !== ch.url) {
          ch.url = next.trim();
          CORE.markDuplicates(state.channels);
          save();
          renderAll();
          toast('地址已更新', 'ok');
        }
      } else if (act === 'delete') {
        removeChannel(id);
        toast('已删除 1 个频道', 'ok');
      }
    });

    // 全选
    $('checkAll').addEventListener('change', function (e) {
      var rows = filteredChannels();
      rows.forEach(function (c) {
        if (e.target.checked) state.selected.add(c.id);
        else state.selected.delete(c.id);
      });
      renderList();
    });

    // 批量移动分类
    $('bulkCategory').addEventListener('change', function (e) {
      var cat = e.target.value;
      e.target.value = '';
      if (!cat) return;
      if (!state.selected.size) { toast('请先选择频道', 'warn'); return; }
      state.channels.forEach(function (c) {
        if (state.selected.has(c.id)) c.category = cat;
      });
      save();
      renderAll();
      toast('已移动 ' + state.selected.size + ' 个频道到「' + cat + '」', 'ok');
    });

    // 批量删除
    $('btnBulkDelete').addEventListener('click', function () {
      if (!state.selected.size) { toast('请先选择频道', 'warn'); return; }
      var n = state.selected.size;
      state.channels = state.channels.filter(function (c) { return !state.selected.has(c.id); });
      state.selected.clear();
      CORE.markDuplicates(state.channels);
      save();
      renderAll();
      toast('已删除 ' + n + ' 个频道', 'ok');
    });

    // 去重
    $('btnDedup').addEventListener('click', function () {
      var dupIds = state.channels.filter(function (c) { return c.dupOf != null; }).map(function (c) { return c.id; });
      if (!dupIds.length) { toast('没有发现重复地址', 'ok'); return; }
      dupIds.forEach(function (id) { state.selected.delete(id); });
      var set = new Set(dupIds);
      state.channels = state.channels.filter(function (c) { return !set.has(c.id); });
      CORE.markDuplicates(state.channels);
      save();
      renderAll();
      toast('已移除 ' + dupIds.length + ' 条重复地址（保留首次出现）', 'ok');
    });

    // 数据源移除
    $('sourceList').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-src]');
      if (!btn) return;
      var sid = Number(btn.getAttribute('data-src'));
      var src = state.sources.find(function (s) { return s.id === sid; });
      if (!src) return;
      var names = state.channels.filter(function (c) { return c.source === src.name; }).length;
      if (!window.confirm('移除数据源「' + src.name + '」及其 ' + names + ' 个频道？')) return;
      state.channels = state.channels.filter(function (c) { return c.source !== src.name; });
      state.sources = state.sources.filter(function (s) { return s.id !== sid; });
      CORE.markDuplicates(state.channels);
      save();
      renderAll();
    });

    // 导出
    $('btnExport').addEventListener('click', function () {
      clearLog('exportLog');
      renderExportCats();
      openModal('exportModal');
    });
    $('exportCats').addEventListener('change', updateExportCount);
    $('btnDownload').addEventListener('click', download);
    $('btnSaveDisk').addEventListener('click', saveToDisk);

    // 清空
    $('btnClearAll').addEventListener('click', function () {
      if (!state.channels.length && !state.sources.length) return;
      if (!window.confirm('清空当前所有频道和数据源？此操作不可撤销。')) return;
      state.channels = [];
      state.sources = [];
      state.selected.clear();
      save();
      renderAll();
      toast('已清空', 'ok');
    });

    // 示例源
    $('btnLoadSample').addEventListener('click', function () {
      var files = ['samples/demo-local.m3u', 'samples/demo-extra.m3u'];
      clearLog('importLog');
      files.reduce(function (chain, f) {
        return chain.then(function () {
          return fetch(f, { cache: 'no-store' }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.text();
          }).then(function (text) {
            var res = addChannelsFromText(text, { name: f.split('/').pop(), type: 'file' });
            reportImport(f.split('/').pop(), res);
          }).catch(function (err) {
            logLine('importLog', '✗ ' + f + '：' + err.message, 'log-err');
          });
        });
      }, Promise.resolve()).then(function () {
        CORE.markDuplicates(state.channels);
        save();
        renderAll();
        toast('示例源已载入（地址为占位示例，不代表可播放）', 'ok');
      });
    });

    // 快捷键
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal.open').forEach(function (m) { m.classList.remove('open'); });
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        $('searchInput').focus();
      }
    });
  }

  function init() {
    load();
    bind();
    renderAll();
    detectServer();

    // 导出文件名默认带日期
    var d = new Date();
    var stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    $('exportName').value = 'playlist-' + stamp + '.m3u';
  }

  document.addEventListener('DOMContentLoaded', init);
})();
