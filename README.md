# my-iptv

自用的直播源仓库：整理好的 M3U 播放列表 + 一个本地整理台。

## 订阅地址（填进播放器）

```
https://raw.githubusercontent.com/2442197681-creator/my-iptv/master/channels.m3u
```

TiviMate / 电视端 IPTV：新增「M3U 播放列表」→ 粘贴上面地址 → 更新即可。

## channels.m3u

- 518 个频道，来自 iptv-org 的中国区源，已按 `group-title` 分为：央视 / 卫视 / 港澳台 / 新闻 / 体育 / 轮播 / 其他
- 标准 M3U：`#EXTM3U` 开头，每条 `#EXTINF` + 下一行原始地址
- UTF-8 无 BOM、LF 换行，直播地址保持原样未改动
- 无法判定的频道保留在「其他」，不删除

## tools/channel-manager（整理台）

本地网页管理台：导入 M3U/M3U8 → 自动分类 → 手动调整 → 导出 M3U。纯 Python 标准库，无需安装依赖。

```powershell
cd tools\channel-manager
py server.py        # 或双击 start.bat
```

浏览器打开 http://127.0.0.1:8787/ 。支持本地文件、网络订阅链接、以及直接读取 `streams/` 下的 m3u。

导出后点「保存到 data 目录」，把 `tools\channel-manager\data\channels.m3u` 复制到仓库根目录覆盖 `channels.m3u`，再提交推送即可。

详细说明见 `tools/channel-manager/README.md`。
