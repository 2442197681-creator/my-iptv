/**
 * IPTV 直播源管理台 —— 核心库
 * 职责：M3U 解析、频道自动分类、标准 M3U 导出、重复识别、地址校验
 * 浏览器（window.IPTVCore）与 Node（module.exports）共用同一份实现。
 *
 * 设计原则：
 *  - 直播地址原样保留，任何分类/整理动作都不改写 URL。
 *  - 分类只影响 group-title 与界面归类，绝不触碰地址。
 *  - 无法判断的频道归入「其他」，永不丢弃。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.IPTVCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** 分类（顺序即界面展示顺序） */
  var CATEGORIES = ['央视', '卫视', '港澳台', '海外', '新闻', '体育', '电影', '电视剧', '动漫', '轮播', '虎牙', '斗鱼', 'YY'];
  /** 兜底分类 */
  var OTHER = '其他';
  /** 界面上的全部归类 */
  var ALL_CATEGORIES = CATEGORIES.concat([OTHER]);

  /**
   * 关键词匹配优先级（与界面展示顺序不同）：
   * 虎牙 > 斗鱼 > YY > 港澳台 > 央视 > 卫视 > 体育 > 海外 > 新闻 > 轮播 > 电影 > 电视剧 > 动漫 > 其他
   * 有意为之：CCTV-5 应归「央视」不是「体育」；凤凰卫视应归「港澳台」不是「卫视」；
   * BBC News 这类带 news 的外国台应归「海外」不是「新闻」；
   * 「虎牙-英雄联盟赛事」应归「虎牙」不是「体育」；电影、电视剧、动漫从轮播里拆出来，
   * 但名字里明确写「轮播」的仍归轮播（如「电影轮播 1」）。
   */
  var PRIORITY = ['虎牙', '斗鱼', 'YY', '港澳台', '央视', '卫视', '体育', '海外', '新闻', '轮播', '电影', '电视剧', '动漫'];

  /**
   * 关键词表（中英双语：仓库 streams/cn.m3u 里大量频道名是英文）
   */
  var KEYWORDS = {
    港澳台: [
      '香港', '港台', '澳门', '澳門', '澳视', '澳視', '澳亚', '澳亞',
      '台湾', '臺灣', '台视', '台視', '中视', '中視', '华视', '華視', '民视', '民視',
      '公视', '公視', '东森', '東森', '中天', '三立', 'tvb', '翡翠台', '明珠台',
      '无线电视', '無綫電視', '凤凰', '鳳凰', '亚视', '亞視', '亚洲电视', '亞洲電視',
      '八大', '龙祥', '龍祥', '靖天', '纬来', '緯來', '非凡', '年代', '壹电视', '壹電視',
      '大爱', '大愛', '好消息', '客家', '原住民', '寰宇', '莲花', '蓮花', '澳门卫视',
      'nowtv', 'now tv', 'viutv', 'hoy', '开电视', '開電視', '港视', '港視', '星空卫视',
      '华娱', '華娛', '美亚', '美亞', '天映', 'hketv', 'tvbs', 'chinese television',
      'hong kong', 'macau', 'macao', 'taiwan', 'phoenix', 'hkstv'
    ],
    央视: [
      'cctv', 'cgtn', 'cetv', '央视', '央視', '中央电视', '中央電視', '中国电视', '中國電視'
    ],
    卫视: ['卫视', '衛視'],
    海外: [
      // 国家 / 地区（中文，含繁体）
      '美国', '美國', '英国', '英國', '日本', '韩国', '韓國', '朝鲜', '朝鮮',
      '新加坡', '马来西亚', '馬來西亞', '泰国', '泰國', '越南', '印度', '印尼',
      '菲律宾', '菲律賓', '俄罗斯', '俄羅斯', '法国', '法國', '德国', '德國',
      '意大利', '西班牙', '葡萄牙', '荷兰', '荷蘭', '瑞士', '瑞典', '挪威',
      '芬兰', '芬蘭', '丹麦', '丹麥', '波兰', '波蘭', '土耳其', '以色列',
      '阿联酋', '阿聯酋', '沙特', '巴西', '阿根廷', '墨西哥', '加拿大',
      '澳大利亚', '澳洲', '新西兰', '新西蘭', '埃及', '南非', '乌克兰', '烏克蘭',
      '希腊', '希臘', '奥地利', '奧地利', '比利时', '比利時', '爱尔兰', '愛爾蘭',
      '巴基斯坦', '孟加拉', '斯里兰卡', '尼泊尔', '柬埔寨', '老挝', '缅甸', '緬甸',
      '哈萨克', '欧洲', '歐洲', '北美', '南美', '中东', '中東', '拉美', '非洲',
      // 国家 / 城市（英文）
      'united states', 'america', 'american', 'usa', ' u.s.', 'britain', 'british',
      'england', 'london', 'japan', 'japanese', 'tokyo', 'korea', 'korean', 'seoul',
      'singapore', 'malaysia', 'thailand', 'thai ', 'vietnam', 'india', 'indian',
      'indonesia', 'philippines', 'russia', 'russian', 'moscow', 'france', 'french',
      'paris', 'germany', 'german', 'italy', 'italian', 'spain', 'spanish', 'portugal',
      'netherlands', 'holland', 'switzerland', 'sweden', 'norway', 'finland', 'denmark',
      'poland', 'turkey', 'israel', 'uae', 'saudi', 'brazil', 'argentina', 'mexico',
      'canada', 'australia', 'sydney', 'new zealand', 'egypt', 'south africa',
      'ukraine', 'greece', 'austria', 'belgium', 'ireland', 'pakistan', 'bangladesh',
      'nepal', 'cambodia', 'myanmar', 'kazakh', 'european', 'europe',
      // 常见国际频道品牌
      'cnn', 'bbc', 'nhk', 'kbs', 'sbs', 'mbc', 'ebs', 'jtbc', 'ytn', 'mnet',
      'arirang', 'tv asahi', 'fuji tv', 'wowow', 'abc', 'nbc', 'cbs', 'fox',
      'sky news', 'euronews', 'france 24', 'deutsche welle', 'al jazeera',
      'aljazeera', 'bloomberg', 'cnbc', 'msnbc', 'pbs', 'c-span', 'trt', 'overseas'
    ],
    体育: [
      '体育', '體育', '足球', '篮球', '籃球', 'nba', 'cba', '英超', '西甲', '意甲', '德甲',
      '法甲', '欧冠', '歐冠', '中超', '亚冠', '亞冠', '网球', '網球', '高尔夫', '高爾夫',
      '赛车', '賽車', 'f1', 'motogp', '搏击', '搏擊', 'ufc', '拳击', '拳擊', '电竞', '電競',
      'espn', '劲爆体育', '勁爆體育', '五星体育', '咪咕体育', '广东体育', '廣東體育',
      '体育赛事', '體育賽事', 'sport', 'sports', 'football', 'soccer', 'golf', 'tennis',
      'boxing', 'wrestling', 'racing', 'formula 1'
    ],
    新闻: [
      '新闻', '新聞', '资讯', '資訊', 'news', '时事', '時事', '头条', '頭條', '快讯', '快訊',
      '观察', '觀察', '焦点', '焦點', '直播间', '直播間', '法治', '深度报道', '深度報導',
      '24h', '24/7', 'headline', '财经', '財經', 'economic'
    ],
    电影: [
      '电影', '電影', '影院', '影迷', '新片', 'movie', 'movies', 'cinema', 'film',
      'hbo', 'cinemax'
    ],
    电视剧: [
      '电视剧', '電視劇', '剧场', '劇場', '剧集', '劇集', '影视', '影視',
      '韩剧', '韓劇', '美剧', '美劇', '日剧', '日劇', '泰剧', '泰劇', '港剧', '港劇',
      'series', 'drama'
    ],
    动漫: [
      '动漫', '動漫', '动画', '動畫', '卡通', '漫画', '漫畫', '番剧', '番劇',
      'anime', 'cartoon', 'bilibili', 'b站', 'acg'
    ],
    虎牙: ['虎牙', 'huya'],
    斗鱼: ['斗鱼', '鬥魚', 'douyu'],
    YY: ['yy'],
    轮播: [
      '轮播', '輪播', '循环', '循環', '综艺', '綜藝', '曲艺', '曲藝', '戏曲', '戲曲',
      '少儿', '少兒', '纪录', '紀錄', '纪实', '紀實', 'documentary'
    ]
  };

  /** group-title 里出现这些词时，作为分类线索（与频道名同等对待） */
  var GROUP_HINTS = KEYWORDS;

  /** 省级电视台（英文名 + TV）→ 卫视，例如 Anhui TV / Dragon TV */
  var PROVINCE_RE = /\b(anhui|beijing|chongqing|fujian|gansu|guangdong|guangxi|guizhou|hainan|hebei|heilongjiang|henan|hubei|hunan|jiangsu|jiangxi|jilin|liaoning|neimenggu|inner mongolia|ningxia|qinghai|shaanxi|shandong|shanghai|shanxi|sichuan|tianjin|tibet|xizang|xinjiang|yunnan|zhejiang|shenzhen|suzhou|hangzhou|nanjing|dragon)\b/i;

  var URL_RE = /^(https?|rtmp|rtmps|rtsp|udp|rtp|mms|mmsh|rtp2|hls|file):\/\//i;

  /** 去掉 BOM 与行尾空白，统一换行 */
  function normalizeText(text) {
    if (text == null) return '';
    return String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }

  /** GitHub blob 网页地址 → raw 原始文件地址；其他地址原样返回 */
  function githubBlobToRaw(url) {
    if (!url) return url;
    var m = String(url).trim().match(
      /^https?:\/\/(?:www\.)?github\.com\/([^\/]+)\/([^\/]+)\/blob\/(.+)$/i
    );
    if (!m) return String(url).trim();
    var user = m[1], repo = m[2], rest = m[3];
    // rest = branch/path/to/file.m3u，默认把第一段当分支名，其余全部保留为路径
    var parts = rest.split('/').filter(Boolean);
    if (!parts.length) return String(url).trim();
    var branch = parts[0];
    var pathParts = parts.slice(1);
    if (!pathParts.length) return String(url).trim();
    return 'https://raw.githubusercontent.com/' + user + '/' + repo + '/' + branch + '/' + pathParts.join('/');
  }

  /** github.com/xxx/blob/... 这类网页地址（不是可订阅的原始文件） */
  function isGithubBlobPage(url) {
    return /^https?:\/\/(?:www\.)?github\.com\/[^\/]+\/[^\/]+\/blob\//i.test(String(url || '').trim());
  }

  /** 地址是否为可用的直播地址（只看格式，不探测可播放性） */
  function isStreamUrl(url) {
    var u = String(url || '').trim();
    if (!URL_RE.test(u)) return false;
    // GitHub blob 是网页，不是直播/订阅文件，不能当成地址
    if (isGithubBlobPage(u)) return false;
    return true;
  }

  /**
   * 用于判重的归一化：仅用于比较，不写回数据。
   * 忽略协议大小写、首尾空白、URL 里的 |User-Agent 等播放参数。
   */
  function normalizeForCompare(url) {
    var u = String(url || '').trim();
    var pipe = u.indexOf('|');
    if (pipe > -1) u = u.slice(0, pipe);
    try {
      var parsed = new URL(u);
      parsed.hash = '';
      return (parsed.protocol + '//' + parsed.host + parsed.pathname + parsed.search).toLowerCase();
    } catch (e) {
      return u.toLowerCase();
    }
  }

  /** 解析 #EXTINF 行 */
  function parseExtinf(line) {
    var body = line.replace(/^#EXTINF\s*:\s*/i, '');
    // 找引号外的第一个逗号，其前是属性区、其后是频道名
    var inQuote = false, splitAt = -1;
    for (var i = 0; i < body.length; i++) {
      var c = body.charAt(i);
      if (c === '"') inQuote = !inQuote;
      else if (c === ',' && !inQuote) { splitAt = i; break; }
    }
    var attrPart = splitAt >= 0 ? body.slice(0, splitAt) : body;
    var name = splitAt >= 0 ? body.slice(splitAt + 1).trim() : '';

    var attrs = {};
    var re = /([A-Za-z0-9_\-]+)\s*=\s*"([^"]*)"/g, m;
    while ((m = re.exec(attrPart)) !== null) attrs[m[1].toLowerCase()] = m[2];
    // 兼容无引号写法：group-title=央视
    var re2 = /([A-Za-z0-9_\-]+)\s*=\s*([^\s",]+)/g;
    while ((m = re2.exec(attrPart)) !== null) {
      var k = m[1].toLowerCase();
      if (attrs[k] === undefined && k !== 'extinf') attrs[k] = m[2];
    }
    return { attrs: attrs, name: name };
  }

  function matchKeyword(text, list) {
    if (!text) return false;
    var t = String(text).toLowerCase();
    for (var i = 0; i < list.length; i++) {
      if (t.indexOf(String(list[i]).toLowerCase()) > -1) return true;
    }
    return false;
  }

  /** 把 CamelCase / 标点 拆成小写词组，便于匹配 tvg-id：AnhuiTV.cn@SD → anhui tv cn sd */
  function splitWords(text) {
    return String(text || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_\-.\/@|()[\]]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  /** 英文台名里的「省 + TV」判定为卫视；含 radio 的不算 */
  function looksLikeSatellite(haystack) {
    var words = splitWords(haystack);
    if (!words || words.indexOf('radio') > -1) return false;
    return /\btv\b/.test(words) && PROVINCE_RE.test(words);
  }

  /**
   * 自动分类：先看频道名 / tvg-id 关键词，再看原始 group-title。
   * 都命中不了 → 「其他」（不删除）。
   */
  function classify(name, group, extra) {
    var tvgId = extra && extra.tvgId ? extra.tvgId : '';
    var haystack = [name || '', tvgId].join(' ');

    for (var i = 0; i < PRIORITY.length; i++) {
      var cat = PRIORITY[i];
      if (matchKeyword(haystack, KEYWORDS[cat])) return cat;
    }
    if (looksLikeSatellite(haystack)) return '卫视';

    for (var j = 0; j < PRIORITY.length; j++) {
      var cat2 = PRIORITY[j];
      if (matchKeyword(group, GROUP_HINTS[cat2])) return cat2;
    }
    return OTHER;
  }

  /**
   * 解析 M3U / M3U8 文本。
   * 兼容：BOM、CRLF、空行、注释行、#EXTGRP、#EXTVLCOPT、属性缺失、
   *      地址带 |User-Agent 参数、无 #EXTM3U 头的裸地址列表。
   */
  function parseM3U(text, options) {
    options = options || {};
    var source = options.source || '';
    var lines = normalizeText(text).split('\n');
    var channels = [];
    var warnings = [];
    var pending = null;     // 正在等待地址的 #EXTINF
    var sawHeader = false;

    function pushChannel(rawUrl, lineNo) {
      var url = String(rawUrl).trim();
      var name = (pending && pending.name) || '';
      var attrs = (pending && pending.attrs) || {};
      if (!name) name = attrs['tvg-name'] || attrs['tvg-id'] || guessNameFromUrl(url);
      if (!name) name = '未命名频道';
      var group = attrs['group-title'] || (pending && pending.group) || '';
      var tvgId = attrs['tvg-id'] || '';
      var ch = {
        name: name.trim(),
        url: url,
        group: String(group || '').trim(),
        tvgId: tvgId,
        tvgName: attrs['tvg-name'] || '',
        tvgLogo: attrs['tvg-logo'] || '',
        source: source,
        line: lineNo,
        category: classify(name, group, { tvgId: tvgId })
      };
      channels.push(ch);
      pending = null;
    }

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      var line = raw.trim();
      var lineNo = i + 1;
      if (!line) continue;

      if (/^#EXTM3U/i.test(line)) { sawHeader = true; continue; }

      if (/^#EXTINF/i.test(line)) {
        if (pending) warnings.push('第 ' + lineNo + ' 行：#EXTINF 后没有跟地址，已跳过上一条');
        pending = parseExtinf(line);
        continue;
      }
      if (/^#EXTGRP\s*:/i.test(line)) {
        if (pending) pending.group = line.replace(/^#EXTGRP\s*:/i, '').trim();
        continue;
      }
      if (/^#EXT-X-/i.test(line)) continue;   // HLS 标签，忽略
      if (/^#EXTIMG/i.test(line)) continue;
      if (/^#/.test(line)) continue;          // 普通注释

      // 地址行
      if (isStreamUrl(line)) {
        pushChannel(line, lineNo);
      } else if (pending) {
        // 少见写法：非标准协议地址（如 //host/path 或局域网路径），仍保留原始内容
        warnings.push('第 ' + lineNo + ' 行：地址格式不常见，已按原文保留：' + line.slice(0, 60));
        pushChannel(line, lineNo);
      } else {
        warnings.push('第 ' + lineNo + ' 行：没有对应 #EXTINF 的内容，已忽略：' + line.slice(0, 60));
      }
    }
    if (pending) warnings.push('文件结尾：#EXTINF 没有对应地址，已跳过');

    return {
      channels: channels,
      warnings: warnings,
      sawHeader: sawHeader,
      stats: {
        total: channels.length,
        invalid: channels.filter(function (c) { return !isStreamUrl(c.url); }).length
      }
    };
  }

  function guessNameFromUrl(url) {
    try {
      var u = new URL(url);
      var last = u.pathname.split('/').filter(Boolean).pop() || u.hostname;
      return decodeURIComponent(last.replace(/\.(m3u8?|ts|flv)$/i, ''));
    } catch (e) {
      return '';
    }
  }

  /**
   * 标记重复：同一地址（归一化后）出现多次，保留第一条为主，其余 dupOf 指向主项序号。
   * 只做标记，不删除任何数据。
   */
  function markDuplicates(channels) {
    var seen = {};
    channels.forEach(function (ch, idx) {
      ch.dupOf = null;
      var key = normalizeForCompare(ch.url);
      if (!key) return;
      if (seen[key] !== undefined) {
        ch.dupOf = seen[key];
      } else {
        seen[key] = idx;
      }
    });
    return channels;
  }

  /** 生成标准 M3U（UTF-8 无 BOM 由调用方负责写入编码） */
  function buildM3U(channels, options) {
    options = options || {};
    var header = options.header || '#EXTM3U';
    var out = [header];
    channels.forEach(function (ch) {
      var attrs = [];
      if (ch.tvgId) attrs.push('tvg-id="' + escAttr(ch.tvgId) + '"');
      attrs.push('tvg-name="' + escAttr(ch.tvgName || ch.name) + '"');
      if (ch.tvgLogo) attrs.push('tvg-logo="' + escAttr(ch.tvgLogo) + '"');
      attrs.push('group-title="' + escAttr(ch.category || OTHER) + '"');
      out.push('#EXTINF:-1 ' + attrs.join(' ') + ',' + cleanName(ch.name));
      out.push(ch.url);   // 原始地址，原样输出
    });
    return out.join('\n') + '\n';
  }

  function escAttr(v) {
    return String(v == null ? '' : v).replace(/"/g, "'").replace(/[\r\n]+/g, ' ');
  }

  function cleanName(v) {
    return String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim();
  }

  /** 按分类统计数量 */
  function countByCategory(channels) {
    var map = {};
    ALL_CATEGORIES.forEach(function (c) { map[c] = 0; });
    channels.forEach(function (ch) {
      var c = ch.category || OTHER;
      if (map[c] === undefined) map[c] = 0;
      map[c]++;
    });
    return map;
  }

  return {
    CATEGORIES: CATEGORIES,
    OTHER: OTHER,
    ALL_CATEGORIES: ALL_CATEGORIES,
    KEYWORDS: KEYWORDS,
    normalizeText: normalizeText,
    githubBlobToRaw: githubBlobToRaw,
    isGithubBlobPage: isGithubBlobPage,
    isStreamUrl: isStreamUrl,
    normalizeForCompare: normalizeForCompare,
    parseExtinf: parseExtinf,
    splitWords: splitWords,
    classify: classify,
    parseM3U: parseM3U,
    markDuplicates: markDuplicates,
    buildM3U: buildM3U,
    countByCategory: countByCategory
  };
});
