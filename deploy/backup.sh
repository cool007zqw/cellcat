#!/usr/bin/env bash
# 暖暖猫舍核心状态定时备份脚本（建议每小时 cron 执行一次）
# 示例 crontab：
#   15 * * * * /opt/cellcat/deploy/backup.sh /opt/cellcat /var/backups/cellcat 7 >> /var/log/cellcat-backup.log 2>&1

set -euo pipefail

APP_DIR="${1:-$(cd "$(dirname "$0")/.." && pwd)}"
BACKUP_DIR="${2:-$APP_DIR/data/backups}"
KEEP_DAYS="${3:-7}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

TARGETS=()
for rel in \
  "data/beta-state.json" \
  "data/beta-state.json.bak" \
  "data/social-state.json" \
  "listings.json" \
  "deployments.devnet.json"
do
  if [ -e "$APP_DIR/$rel" ]; then
    TARGETS+=("$rel")
  fi
done

if [ "${#TARGETS[@]}" -eq 0 ]; then
  echo "[$STAMP] 未找到可备份的状态文件，跳过"
  exit 0
fi

ARCHIVE="$BACKUP_DIR/cellcat-state-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$APP_DIR" "${TARGETS[@]}"
chmod 600 "$ARCHIVE"

# 清理过期快照
find "$BACKUP_DIR" -maxdepth 1 -name 'cellcat-state-*.tar.gz' -type f -mtime +"$KEEP_DAYS" -delete

echo "[$STAMP] 备份完成: $ARCHIVE (${#TARGETS[@]} 项，保留 ${KEEP_DAYS} 天)"
