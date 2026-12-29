# 暖暖猫舍（CellCat）内测上线部署清单

面向单台服务器同时运行 **CKB devnet + `scripts/serve.mjs` + HTTPS 反代** 的上线步骤。

## 1. 准备代码与构建产物

```bash
npm ci
npm run vendor        # 生成 web/vendor/ccc.js
npm run chain         # 从 deployments.devnet.json 生成 web/devnet.json
npm run parity:check  # 校验 JS / Rust 基因一致性
```

## 2. 清空测试脏数据（首次内测前）

```bash
# 先停掉旧的 serve.mjs，再执行（自动备份到 data/backups/）
node scripts/reset-beta.mjs --confirm
```

如果同时需要重置链状态，先重起一份干净的 CKB devnet，再重新跑部署脚本并执行 `npm run chain`。

## 3. 配置生产环境变量与守护进程

```bash
sudo mkdir -p /etc/cellcat
sudo cp deploy/env.production.example /etc/cellcat/cellcat.env
sudo chmod 600 /etc/cellcat/cellcat.env
# 编辑 /etc/cellcat/cellcat.env，务必把 ADMIN_TOKEN 改为 `openssl rand -hex 24` 生成的随机值

sudo cp deploy/cellcat.service.example /etc/systemd/system/cellcat.service
sudo systemctl daemon-reload
sudo systemctl enable --now cellcat
```

## 4. 配置 HTTPS 反向代理（二选一）

- **Caddy（推荐，自动续签证书）**：参考 `deploy/Caddyfile.example`
- **Nginx**：参考 `deploy/nginx.conf.example`（注意用 `$remote_addr` 覆盖 `X-Forwarded-For`）

## 5. 上线验收与放码

```bash
# 1) 检查服务健康状态（应返回 HTTP 200 且 chain.reachable=true, treasury.ok=true）
curl -s http://127.0.0.1:5178/api/health | jq .

# 2) 确认调试页与私钥已屏蔽（应分别返回 404 和不含 accounts 的 JSON）
curl -i http://127.0.0.1:5178/dev.html
curl -s http://127.0.0.1:5178/devnet.json | grep -c privateKey  # 应为 0

# 3) 生成首批内测邀请码
npm run invite -- gen 20 --note "batch-1"
```

## 6. 定时备份与健康监控

```bash
chmod +x deploy/backup.sh
# crontab -e 每小时 15 分自动备份并保留 7 天：
# 15 * * * * /opt/cellcat/deploy/backup.sh /opt/cellcat /var/backups/cellcat 7 >> /var/log/cellcat-backup.log 2>&1
```

监控告警建议每分钟轮询 `GET /api/health`：返回非 `200`（如链节点中断或金库余额低于 `HEALTH_MIN_TREASURY_CKB`）即触发告警。
