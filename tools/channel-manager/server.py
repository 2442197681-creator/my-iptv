#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
IPTV 直播源管理台 —— 本地服务

放在仓库的 tools/channel-manager/ 下运行，负责三件事：
  1. 提供管理界面（public 目录静态文件）
  2. 提供订阅链接读取代理 /api/fetch（绕开浏览器跨域限制）
  3. 直接读取仓库内 streams/*.m3u，并可把整理结果写回 data 目录

只依赖 Python 标准库，不需要 npm install。
启动：py server.py
"""

import gzip
import json
import os
import re
import socket
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zlib
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
DATA_DIR = os.path.join(BASE_DIR, "data")
# 仓库根目录：本工具位于 <repo>/tools/channel-manager/
REPO_ROOT = os.path.abspath(os.path.join(BASE_DIR, "..", ".."))
STREAMS_DIR = os.path.join(REPO_ROOT, "streams")

DEFAULT_PORT = 8787
PORT_TRIES = 12

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 IPTVManager/1.0")

M3U_HINT_RE = re.compile(r"#EXTM3U|#EXTINF|#EXT-X-", re.I)


def decode_bytes(raw, content_type=""):
    """按 UTF-8 → GB18030 → BIG5 顺序解码，返回 (文本, 编码名)"""
    for enc in ("utf-8-sig", "utf-8", "gb18030", "big5"):
        try:
            return raw.decode(enc), enc
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace"), "utf-8(replace)"


def decompress(raw, encoding):
    encoding = (encoding or "").lower()
    try:
        if "gzip" in encoding:
            return gzip.decompress(raw), None
        if "deflate" in encoding:
            try:
                return zlib.decompress(raw), None
            except zlib.error:
                return zlib.decompress(raw, -zlib.MAX_WBITS), None
    except Exception as exc:  # noqa: BLE001
        return raw, f"内容解压失败，已按原始字节处理：{exc}"
    return raw, None


def github_blob_candidates(url):
    """GitHub blob 网页地址 → 候选 raw 地址列表。

    形如 /blob/<branch>/<path>，而分支名本身可能含斜杠（feat/xxx），
    无法静态确定切分点，于是按「分支段数从少到多」生成候选，由调用方逐个试。
    """
    m = re.match(r"^https?://(?:www\.)?github\.com/([^/]+)/([^/]+)/blob/(.+)$", url.strip(), re.I)
    if not m:
        return [url.strip()], False
    user, repo, rest = m.group(1), m.group(2), m.group(3)
    parts = [p for p in rest.split("/") if p]
    candidates = []
    for i in range(1, len(parts)):
        branch = "/".join(parts[:i])
        path = "/".join(parts[i:])
        candidates.append(
            "https://raw.githubusercontent.com/%s/%s/%s/%s" % (user, repo, branch, path)
        )
    return candidates, True


def _http_get(url, timeout=20):
    """GET 一个 URL，返回原始字节与响应信息；失败抛带中文原因的 ValueError"""
    req = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "text/plain,application/vnd.apple.mpegurl,application/x-mpegURL,*/*",
        "Accept-Language": "zh-CN,zh;q=0.9",
        "Cache-Control": "no-cache",
    })
    context = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=context) as resp:
            raw = resp.read(12 * 1024 * 1024)
            raw, warn = decompress(raw, resp.headers.get("Content-Encoding"))
            return {
                "raw": raw,
                "status": resp.status,
                "finalUrl": resp.geturl(),
                "contentType": resp.headers.get("Content-Type", ""),
                "warning": warn,
            }
    except urllib.error.HTTPError as exc:
        detail = {403: "服务器拒绝访问（403），可能需要鉴权或防盗链",
                  404: "文件不存在（404），请确认仓库路径与分支名",
                  429: "请求过于频繁（429），请稍后再试",
                  500: "对方服务器内部错误（500）"}.get(exc.code, f"HTTP 错误 {exc.code}")
        raise ValueError(f"读取失败：{detail}") from exc
    except urllib.error.URLError as exc:
        reason = exc.reason
        if isinstance(reason, socket.timeout):
            raise ValueError("读取超时（20 秒），地址可能不可达或网络不通") from exc
        if isinstance(reason, ssl.SSLError):
            raise ValueError(f"HTTPS 证书验证失败：{reason}") from exc
        if isinstance(reason, socket.gaierror):
            raise ValueError(f"域名解析失败：{reason}（请检查地址拼写或网络）") from exc
        raise ValueError(f"网络请求失败：{reason}") from exc
    except socket.timeout as exc:
        raise ValueError("读取超时（20 秒），地址可能不可达或网络不通") from exc
    except Exception as exc:  # noqa: BLE001
        raise ValueError(f"读取失败：{exc}") from exc


def fetch_playlist(url):
    """读取远程 M3U；成功返回 dict，失败抛 ValueError（带具体原因）"""
    url = (url or "").strip()
    if not url:
        raise ValueError("订阅地址为空")
    if not re.match(r"^https?://", url, re.I):
        raise ValueError("只支持 http / https 订阅链接")

    candidates, converted = github_blob_candidates(url)
    resp = None
    used_url = candidates[0]
    last_error = None
    for candidate in candidates:
        try:
            resp = _http_get(candidate)
            used_url = candidate
            break
        except ValueError as exc:
            last_error = exc
    if resp is None:
        if converted:
            raise ValueError(
                "GitHub 网页地址转换后仍读取失败（已尝试 %d 种分支写法的 Raw 地址）：%s"
                % (len(candidates), last_error)
            )
        raise last_error if last_error else ValueError("读取失败")

    raw = resp["raw"]
    text, encoding = decode_bytes(raw, resp["contentType"])
    head = text.lstrip()[:400].lower()
    if head.startswith("<!doctype html") or head.startswith("<html") or "<html" in head:
        raise ValueError("该地址返回的是网页 HTML，不是 M3U 文本。若来自 GitHub，请改用 Raw 地址"
                         "（https://raw.githubusercontent.com/...）")
    if not M3U_HINT_RE.search(text):
        if not re.search(r"^[a-z]+://", text, re.I | re.M):
            raise ValueError("内容不是有效的 M3U 直播源（未找到 #EXTM3U / #EXTINF，也没有可用地址）")

    return {
        "ok": True,
        "text": text,
        "url": url,
        "finalUrl": resp["finalUrl"],
        "rawUrl": used_url,
        "convertedFromBlob": converted,
        "status": resp["status"],
        "contentType": resp["contentType"],
        "bytes": len(raw),
        "encoding": encoding,
        "warning": resp["warning"],
    }


def list_repo_streams():
    """列出仓库 streams 目录下的 m3u 文件"""
    if not os.path.isdir(STREAMS_DIR):
        return []
    items = []
    for name in sorted(os.listdir(STREAMS_DIR)):
        if not name.lower().endswith((".m3u", ".m3u8")):
            continue
        path = os.path.join(STREAMS_DIR, name)
        if not os.path.isfile(path):
            continue
        try:
            size = os.path.getsize(path)
            channels = 0
            try:
                with open(path, "r", encoding="utf-8", errors="replace") as fh:
                    channels = fh.read().count("#EXTINF")
            except OSError:
                pass
            items.append({"name": name, "size": size, "channels": channels})
        except OSError:
            continue
    return items


def read_repo_stream(filename):
    """按文件名读取仓库 streams 下的文件（防目录穿越）"""
    name = os.path.basename((filename or "").strip())
    if not name or not name.lower().endswith((".m3u", ".m3u8")):
        raise ValueError("文件名不合法")
    path = os.path.abspath(os.path.join(STREAMS_DIR, name))
    if not path.startswith(os.path.abspath(STREAMS_DIR) + os.sep):
        raise ValueError("文件名不合法")
    if not os.path.isfile(path):
        raise ValueError(f"仓库里没有这个文件：streams/{name}")
    with open(path, "rb") as fh:
        raw = fh.read()
    text, encoding = decode_bytes(raw)
    return {"ok": True, "name": name, "text": text, "encoding": encoding,
            "bytes": len(raw), "channels": text.count("#EXTINF")}


class Handler(SimpleHTTPRequestHandler):
    server_version = "IPTVManager/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    # ---------- 响应工具 ----------
    def _json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0:
            return {}
        raw = self.rfile.read(min(length, 32 * 1024 * 1024))
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:  # noqa: BLE001
            return {}

    # ---------- 路由 ----------
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self._json({
                "ok": True,
                "app": "IPTV 直播源管理台",
                "version": "1.1",
                "dataDir": DATA_DIR,
                "repoRoot": REPO_ROOT,
                "streamsDir": STREAMS_DIR,
                "streamsExists": os.path.isdir(STREAMS_DIR),
                "python": sys.version.split()[0],
            })
            return

        if path == "/api/fetch":
            self._handle_fetch((query.get("url") or [""])[0])
            return

        if path == "/api/repo/streams":
            try:
                self._json({"ok": True, "dir": STREAMS_DIR, "streams": list_repo_streams()})
            except Exception as exc:  # noqa: BLE001
                self._json({"ok": False, "error": f"读取 streams 目录失败：{exc}"})
            return

        if path == "/api/repo/stream":
            try:
                self._json(read_repo_stream((query.get("file") or [""])[0]))
            except ValueError as exc:
                self._json({"ok": False, "error": str(exc)})
            return

        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/fetch":
            body = self._read_json()
            self._handle_fetch((body.get("url") or "").strip())
            return

        if path == "/api/save":
            body = self._read_json()
            content = body.get("content") or ""
            filename = (body.get("filename") or "playlist.m3u").strip()
            filename = re.sub(r"[\\/:*?\"<>|]+", "_", filename) or "playlist.m3u"
            if not filename.lower().endswith((".m3u", ".m3u8", ".txt")):
                filename += ".m3u"
            if not content.strip():
                self._json({"ok": False, "error": "内容为空，未写入文件"}, 400)
                return
            os.makedirs(DATA_DIR, exist_ok=True)
            target = os.path.join(DATA_DIR, filename)
            # 统一成 LF 换行 + UTF-8 无 BOM
            payload = content.replace("\r\n", "\n").replace("\r", "\n")
            with open(target, "w", encoding="utf-8", newline="\n") as fh:
                fh.write(payload)
            self._json({
                "ok": True,
                "path": target,
                "filename": filename,
                "bytes": os.path.getsize(target),
                "lines": payload.count("\n"),
            })
            return

        self._json({"ok": False, "error": "未知接口"}, 404)

    def _handle_fetch(self, target):
        try:
            self._json(fetch_playlist(target))
        except ValueError as exc:
            self._json({"ok": False, "error": str(exc), "url": target}, 200)


def find_port(start=DEFAULT_PORT):
    for offset in range(PORT_TRIES):
        port = start + offset
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    raise SystemExit("端口 8787-8798 都被占用，请先关闭占用程序再试")


def main():
    port = find_port()
    handler = partial(Handler, directory=PUBLIC_DIR)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), handler)
    url = f"http://127.0.0.1:{port}/"

    print("=" * 60)
    print("  IPTV 直播源管理台 已启动")
    print(f"  界面地址：{url}")
    print(f"  仓库根目录：{REPO_ROOT}")
    print(f"  仓库源目录：{STREAMS_DIR}")
    print(f"  导出目录：{DATA_DIR}")
    print("  关闭窗口或按 Ctrl+C 停止")
    print("=" * 60)

    if "--no-open" not in sys.argv:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
