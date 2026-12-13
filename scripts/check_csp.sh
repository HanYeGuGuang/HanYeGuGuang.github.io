#!/usr/bin/env bash
# 严格 CSP 防回流：主页与 404 不得出现内联脚本、带额外属性的 <script>、内联事件处理器。
# 用法：scripts/check_csp.sh index.html 404.html
set -u
fail=0
for f in "$@"; do
  # 1) 每个 <script 开头的行必须是白名单形式：<script src="…" defer></script>
  bad=$(grep -nE '<script' "$f" | grep -vE '^[0-9]+:\s*<script src="[^"]+" defer></script>\s*$' || true)
  if [ -n "$bad" ]; then echo "[$f] 非白名单 <script>（只允许 <script src=\"…\" defer></script>）："; echo "$bad"; fail=1; fi
  # 2) 内联事件处理器：不做任何 src 过滤
  bad=$(grep -nE '\son[a-z]+\s*=' "$f" || true)
  if [ -n "$bad" ]; then echo "[$f] 发现内联事件处理器："; echo "$bad"; fail=1; fi
done
[ $fail -eq 0 ] && echo "csp-guard ok"
exit $fail
