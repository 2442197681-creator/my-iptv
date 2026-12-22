#!/usr/bin/env python3
"""重温经典(5gtv CBN XP cwjdHD) 直链刷新，输出 m3u 到 stdout"""
import time,hashlib,random,json,urllib.request,sys
from urllib.parse import urlsplit

RID=30167
NAME='重温经典'

def sign(inp):
    ts=int(time.time()); cs='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
    rs=''.join(random.choice(cs) for _ in range(random.randint(4,10)))
    return '%d-%s-%s'%(ts,rs,hashlib.md5(('%s-%d-%s-01234ibcp9'%(inp,ts,rs)).encode()).hexdigest())

def hdr(s):
    return {'charset':'UTF-8','channelId':'cbn','deviceType':'2048','releaseVersion':'2.0.4',
    'releaseVersionCode':'204','uId':'','os':'Android',
    'deviceId':hashlib.md5(str(time.time()).encode()).hexdigest(),'API-VERSION':'2',
    'orgCode':'','token':'','isGd':'','User-Agent':'okhttp/3.14.9','Accept':'*/*','sign':s}

def fetch(rid=RID):
    body=json.dumps({'resId':str(rid),'resourceStreamId':str(rid)}).encode()
    h=hdr(sign('/v1/resourceProductRightsAuth')); h['Content-Type']='application/json'
    h['Host']='saleservice.5gtv.com.cn'
    req=urllib.request.Request('https://saleservice.5gtv.com.cn/v1/resourceProductRightsAuth',
        data=body,headers=h,method='POST')
    u1=json.loads(urllib.request.urlopen(req,timeout=15).read().decode())['data']['url']+'&t=1&v=204'
    p=urlsplit(u1); uri=p.path+('?'+p.query if p.query else '')
    h2=hdr(sign(uri)); h2['Host']='live-dispatcher.5gtv.com.cn'
    return json.loads(urllib.request.urlopen(urllib.request.Request(u1,headers=h2),timeout=15).read().decode())['data']['url']

if __name__=='__main__':
    try:
        u=fetch()
    except Exception as e:
        print('取流失败: %s'%e,file=sys.stderr); sys.exit(1)
    print('#EXTM3U')
    print('#EXTINF:-1 tvg-name="%s" group-title="重温经典",%s'%(NAME,NAME))
    print(u)
