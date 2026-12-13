#!/usr/bin/env python3
"""检查 HTML 标签是否正确配对、id 是否重复、本地资源引用是否存在。用法：check_html.py a.html b.html"""
import os, re, sys, collections
from html.parser import HTMLParser

VOID = {'meta', 'link', 'img', 'input', 'br', 'hr', 'source', 'area', 'base', 'col', 'embed', 'track', 'wbr'}

class P(HTMLParser):
    def __init__(self):
        super().__init__(); self.stack = []; self.ids = []; self.refs = []; self.errors = []
    def handle_starttag(self, t, attrs):
        a = dict(attrs)
        if 'id' in a: self.ids.append(a['id'])
        for k in ('src', 'href'):
            v = a.get(k)
            if v and not re.match(r'^(https?:|mailto:|tel:|data:|#|//|javascript:)', v):
                self.refs.append(v)
        if t not in VOID: self.stack.append(t)
    def handle_endtag(self, t):
        if t in VOID: return
        if not self.stack or self.stack[-1] != t:
            self.errors.append(f'标签不配对: </{t}> 附近 {self.getpos()}，当前栈顶 {self.stack[-1:]}')
        else:
            self.stack.pop()

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bad = 0
for path in sys.argv[1:]:
    p = P(); p.feed(open(path, encoding='utf8').read())
    errs = list(p.errors)
    if p.stack: errs.append(f'未闭合标签: {p.stack}')
    errs += [f'重复 id: {k}' for k, v in collections.Counter(p.ids).items() if v > 1]
    base = os.path.dirname(os.path.abspath(path))
    for r in p.refs:
        clean = r.split('#')[0].split('?')[0]
        if clean in ('', '/'): continue
        # 以 / 开头的绝对路径按仓库根目录解析（GitHub Pages 根域名站点）；其余相对当前文件
        f = os.path.join(ROOT, clean.lstrip('/')) if clean.startswith('/') else os.path.join(base, clean)
        if not os.path.exists(f): errs.append(f'本地资源不存在: {r}')
    print(('FAIL ' if errs else 'ok   ') + path)
    for e in errs: print('   ', e)
    bad += bool(errs)
sys.exit(1 if bad else 0)
