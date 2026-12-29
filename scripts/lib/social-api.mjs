// 暖暖猫舍社交 API：状态同步、陪伴、串门、礼盒、日常奖、领养记录。
// 从 serve.mjs 拆出，依赖全部由 createSocialApi 注入，便于单测与替换传输层。
// 路由约定：处理过的请求返回 true，未匹配返回 false（由调用方继续派发）。

import { ccc } from '@ckb-ccc/shell';
import { LOCI } from '../../web/loci.js';
import { decodeCat, isOfficialCatType, listMarketListings } from '../../web/chain.js';

const ALLOWED_ALBUM_AXES = new Set(LOCI.map((l) => l.k));
const MAX_FEAST_BADGE_CATS = 200;
const HEX32_RE = /^(?:0x)?[0-9a-fA-F]{64}$/;
const TXHASH_RE = /^0x[0-9a-fA-F]{64}$/;

export function createSocialApi({
  readJsonBody,
  resolveActor,
  sendJson,
  withSocialState,
  loadSocialState,
  normLock,
  sanitizeNote,
  uid,
  todayKey,
  ensurePlayer,
  applyDailyCheckIn,
  ensureCatCare,
  ensureDailyStats,
  careLevelForXp,
  dailyRewardPayloadOf,
  dailyRewardInFlight,
  canAccessDevAccounts,
  listAllKnownHouses,
  findHouseByQuery,
  getHouseCats,
  getHouseCatCounts = () => new Map(),
  refreshHouseCatCounts = null,
  fundPlayerAddress,
  checkIpRateLimit = null,
  clientIp = null,
  ckbRpc = null,
  readRawDevnetConfig = null,
  CKB_RPC,
  DAILY_REWARD_CKB,
  DAILY_REWARD_MAX_COUNT = Math.max(1, Number(process.env.DAILY_REWARD_MAX_COUNT || 60)),
  DIAMOND_CKB,
}) {
  return async function socialApi(path, req, res, url) {
    const reply = (status, body) => {
      sendJson(res, status, body);
      return true;
    };
    /* --------------------------- 情绪陪伴 / 图鉴 / 串门 / 礼盒 / 闺蜜结亲 API --------------------------- */

    if (path === '/api/social/state' && req.method === 'GET') {
      const actor = resolveActor(req, url);
      if (!actor) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      const payload = await withSocialState((st, markDirty) => {
        const existed = Boolean(st.players[actor.lockArgs]);
        const player = ensurePlayer(st, actor.lockArgs, actor.joinedAt);
        const checkedIn = applyDailyCheckIn(player);
        if (!existed || checkedIn) markDirty();

        const incomingGifts = st.gifts.filter((g) => normLock(g.toLockArgs) === actor.lockArgs && !g.openedAt);
        const giftHistory = st.gifts
          .filter((g) => normLock(g.toLockArgs) === actor.lockArgs || normLock(g.fromLockArgs) === actor.lockArgs)
          .slice(0, 30);
        const dailyReward = dailyRewardPayloadOf(player);
        return { player, checkedIn, dailyReward, incomingGifts, giftHistory };
      });

      return reply( 200, { ok: true, ...payload });
    }

    if (path === '/api/social/sync' && req.method === 'POST') {
      if (typeof checkIpRateLimit === 'function' && typeof clientIp === 'function') {
        const lim = checkIpRateLimit('social_sync', clientIp(req), { maxHits: 60, windowMs: 60_000 });
        if (!lim.ok) return reply(429, { ok: false, error: lim.error });
      }
      const body = await readJsonBody(req);
      const actor = resolveActor(req, url, body);
      if (!actor) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      const player = await withSocialState((st, markDirty) => {
        const p = ensurePlayer(st, actor.lockArgs, actor.joinedAt);
        if (Array.isArray(body.pinnedCats)) {
          p.pinnedCats = body.pinnedCats
            .map((x) => sanitizeNote(x, 68).toLowerCase())
            .filter(Boolean)
            .slice(0, 3);
        }
        if (Array.isArray(body.favorites)) {
          p.favorites = [
            ...new Set(body.favorites.map((x) => sanitizeNote(x, 68).toLowerCase()).filter(Boolean)),
          ].slice(0, 200);
        }
        if (Array.isArray(body.wishlist)) {
          p.wishlist = [
            ...new Set(body.wishlist.map((x) => sanitizeNote(x, 64)).filter(Boolean)),
          ].slice(0, 200);
        }
        if (typeof body.activeWindowTheme === 'string' && body.activeWindowTheme.length <= 24) {
          p.activeWindowTheme = body.activeWindowTheme;
        }
        if (typeof body.activeCardFrame === 'string' && body.activeCardFrame.length <= 24) {
          p.activeCardFrame = body.activeCardFrame;
        }
        if (typeof body.houseMotto === 'string') {
          const cleanMotto = sanitizeNote(body.houseMotto, 40);
          if (cleanMotto) p.houseMotto = cleanMotto;
        }
        if (body.windowDecor && typeof body.windowDecor === 'object') {
          const d = body.windowDecor;
          p.windowDecor = {
            left: typeof d.left === 'string' ? d.left.slice(0, 24) : '',
            center: typeof d.center === 'string' ? d.center.slice(0, 24) : '',
            right: typeof d.right === 'string' ? d.right.slice(0, 24) : '',
          };
        }
        if (body.addMoodLog && typeof body.addMoodLog === 'object') {
          const m = body.addMoodLog;
          const dateKey = sanitizeNote(m.date, 16) || todayKey();
          const entry = {
            date: dateKey,
            moodId: sanitizeNote(m.moodId, 20) || 'calm',
            catName: sanitizeNote(m.catName, 16) || '小猫',
            catDnaHex: String(m.catDnaHex || '').toLowerCase().slice(0, 68),
            reply: sanitizeNote(m.reply, 90) || '今天辛苦啦，陪你一起慢慢呼吸。',
            at: Date.now(),
          };
          p.moodLogs = [entry, ...p.moodLogs.filter((x) => x.date !== dateKey)].slice(0, 60);
        }
        if (body.addFeastBadge && typeof body.addFeastBadge === 'object') {
          const rawKey = String(body.addFeastBadge.dnaHex || '').replace(/^0x/i, '').toLowerCase();
          const treatId = sanitizeNote(body.addFeastBadge.treatId, 24);
          if (/^[0-9a-f]{64}$/.test(rawKey) && treatId) {
            const hasKey = Object.prototype.hasOwnProperty.call(p.feastBadges, rawKey);
            if (hasKey || Object.keys(p.feastBadges).length < MAX_FEAST_BADGE_CATS) {
              const prev = Array.isArray(p.feastBadges[rawKey]) ? p.feastBadges[rawKey] : [];
              if (!prev.includes(treatId)) p.feastBadges[rawKey] = [...prev, treatId].slice(0, 12);
            }
          }
        }
        if (body.wanderLog && typeof body.wanderLog === 'object') {
          const w = body.wanderLog;
          // 强制绑定服务端当日日期，防止客户端篡改 w.date 无限刷小鱼干
          const today = todayKey();
          const wasClaimed = p.wanderLog?.date === today && Boolean(p.wanderLog?.claimed);
          p.wanderLog = {
            date: today,
            catName: sanitizeNote(w.catName, 16) || '小猫',
            catDnaHex: String(w.catDnaHex || '').toLowerCase().slice(0, 68),
            targetHouseName: sanitizeNote(w.targetHouseName, 24) || '邻居小屋',
            targetLockArgs: String(w.targetLockArgs || '').toLowerCase().slice(0, 80),
            story: sanitizeNote(w.story, 90) || '',
            fishBonus: Math.min(3, Math.max(0, Number(w.fishBonus || 2))),
            claimed: Boolean(w.claimed || wasClaimed),
          };
          if (w.claimed && !wasClaimed) {
            p.fish = Math.min(30, (p.fish || 0) + p.wanderLog.fishBonus);
          }
        }
        if (body.albumPatch && typeof body.albumPatch === 'object') {
          // V-07 防线：仅允许 32 个官方基因座白名单键，防止任意键/原型键膨胀 social-state.json
          for (const [axis, indices] of Object.entries(body.albumPatch)) {
            if (!ALLOWED_ALBUM_AXES.has(axis) || !Array.isArray(indices)) continue;
            const prev = new Set(Array.isArray(p.album[axis]) ? p.album[axis] : []);
            for (const idx of indices) {
              const n = Number(idx);
              if (Number.isInteger(n) && n >= 0 && n <= 15) prev.add(n);
            }
            p.album[axis] = [...prev].sort((a, b) => a - b);
          }
        }
        markDirty();
        return p;
      });

      return reply( 200, { ok: true, player });
    }

    if (path === '/api/social/care' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const actor = resolveActor(req, url, body);
      if (!actor) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      const dnaHex = String(body.dnaHex || '').replace(/^0x/i, '').toLowerCase();
      const action = String(body.action || 'pet');
      if (!/^[0-9a-f]{64}$/.test(dnaHex)) return reply(400, { ok: false, error: '小猫基因标识格式非法' });
      if (!['pet', 'brush', 'fish', 'toy'].includes(action)) {
        return reply( 400, { ok: false, error: '未知的陪伴方式' });
      }
      // 校验该小猫确实属于当前玩家小屋（含名下 sale-lock 挂单猫），防止无猫账号用假 dnaHex 刷取每日暖心奖（AUD-08：节点异常时 Fail-Closed）
      if (actor.lock) {
        try {
          const ownCats = await getHouseCats(CKB_RPC, actor.lock);
          if (!Array.isArray(ownCats)) {
            return reply(503, { ok: false, error: '链节点暂时繁忙，请稍后再陪伴小猫' });
          }
          let owns = ownCats.some((c) => {
            const h = Array.from(c.dna || [], (b) => b.toString(16).padStart(2, '0')).join('');
            return h === dnaHex;
          });
          if (!owns && typeof readRawDevnetConfig === 'function') {
            const cfg = readRawDevnetConfig();
            if (cfg?.sale?.codeHash && cfg?.cat?.codeHash) {
              const ownerLockHash = ccc.Script.from(actor.lock).hash().toLowerCase();
              const listedCats = await listMarketListings(CKB_RPC, cfg.sale.codeHash, cfg.cat.codeHash, {
                cfgHash: cfg.config?.scriptHash,
                ownerLockHash,
              });
              owns = listedCats.some((c) => {
                const h = Array.from(c.dna || [], (b) => b.toString(16).padStart(2, '0')).join('');
                return h === dnaHex;
              });
            }
          }
          // 0-conf 极速模式：刚广播入池尚未进块的新猫允许通过 txHash 核验 mempool 输出归属
          const txHash = String(body.txHash || '').trim().toLowerCase();
          if (!owns && TXHASH_RE.test(txHash) && typeof ckbRpc === 'function' && CKB_RPC) {
            const cfg = typeof readRawDevnetConfig === 'function' ? readRawDevnetConfig() : null;
            const txInfo = await ckbRpc(CKB_RPC, 'get_transaction', [txHash]).catch(() => null);
            const status = txInfo?.tx_status?.status;
            if (txInfo?.transaction && ['pending', 'proposed', 'committed'].includes(status)) {
              const outs = txInfo.transaction.outputs || [];
              const outsData = txInfo.transaction.outputs_data || [];
              for (let i = 0; i < outs.length; i++) {
                const o = outs[i];
                const l = o?.lock;
                if (
                  String(l?.code_hash || '').toLowerCase() !== String(actor.lock.codeHash || actor.lock.code_hash || '').toLowerCase() ||
                  String(l?.hash_type || '').toLowerCase() !== String(actor.lock.hashType || actor.lock.hash_type || '').toLowerCase() ||
                  normLock(l?.args) !== actor.lockArgs
                ) {
                  continue;
                }
                if (cfg?.cat?.codeHash && !isOfficialCatType(o.type, cfg.cat.codeHash, cfg.config?.scriptHash)) {
                  continue;
                }
                const dec = decodeCat(outsData[i] || '0x');
                if (!dec) continue;
                const decDna = Array.from(dec.dna, (b) => b.toString(16).padStart(2, '0')).join('');
                if (decDna === dnaHex) {
                  owns = true;
                  break;
                }
              }
            }
          }
          if (!owns) return reply(403, { ok: false, error: '只能陪伴自己小屋里的链上小猫哦' });
        } catch {
          return reply(503, { ok: false, error: '链节点暂时不可达，无法核验小猫归属，请稍后再试' });
        }
      }

      const out = await withSocialState((st, markDirty) => {
        const p = ensurePlayer(st, actor.lockArgs, actor.joinedAt);
        applyDailyCheckIn(p);
        const c = ensureCatCare(p, dnaHex);

        const limits = { pet: 6, brush: 2, fish: 3, toy: 2 };
        const xpGain = { pet: 3, brush: 10, fish: 14, toy: 12 };
        const fishCost = action === 'fish' ? 1 : 0;

        if (fishCost > 0 && p.fish < fishCost) {
          return { code: 400, error: '今天的小鱼干吃完啦，明天登录会自动补满哦' };
        }

        const used = c.dailyActions[action] || 0;
        const reachedLimit = used >= limits[action];
        let addedXp = 0;
        if (!reachedLimit) {
          c.dailyActions[action] = used + 1;
          if (fishCost > 0) p.fish -= fishCost;
          addedXp = xpGain[action];
          c.xp += addedXp;
          const ds = ensureDailyStats(p);
          ds.careCount += 1;
        }
        if (action === 'pet') c.totalPets = (c.totalPets || 0) + 1;
        const prevLv = c.level || 1;
        c.level = careLevelForXp(c.xp);

        let newDiary = null;
        const today = todayKey();
        const diaryText = sanitizeNote(body.diaryText, 120);
        if (diaryText && !c.diaries.some((d) => d.date === today)) {
          newDiary = {
            id: uid('dy'),
            date: today,
            text: diaryText,
            mood: sanitizeNote(body.mood, 12) || '开心',
            at: Date.now(),
          };
          c.diaries.unshift(newDiary);
          if (c.diaries.length > 20) c.diaries.length = 20;
        }

        markDirty();
        return {
          ok: true,
          fish: p.fish,
          care: c,
          addedXp,
          leveledUp: c.level > prevLv,
          reachedLimit,
          newDiary,
          dailyReward: dailyRewardPayloadOf(p),
        };
      });

      if (!out.ok) return reply( out.code || 400, { ok: false, error: out.error });
      return reply( 200, out);
    }

    if (path === '/api/social/neighbors' && req.method === 'GET') {
      const includeDev = canAccessDevAccounts(req, url);
      const actor = resolveActor(req, url);
      const st = loadSocialState();
      if (typeof refreshHouseCatCounts === 'function') void refreshHouseCatCounts();
      const counts = getHouseCatCounts();
      const houses = listAllKnownHouses(includeDev)
        .filter((h) => !actor || h.lockArgs !== actor.lockArgs)
        .slice(0, 40)
        .map((h) => {
          const ps = st.players[h.lockArgs];
          return {
            code: h.houseCode,
            houseCode: h.houseCode,
            houseName: h.houseName,
            lockArgs: h.lockArgs,
            lock: h.lock,
            pawCount: ps?.pawCount || 0,
            catCount: counts.get(h.lockArgs) ?? null,
            activeWindowTheme: ps?.activeWindowTheme || 'default',
          };
        });
      return reply( 200, { ok: true, neighbors: houses });
    }

    if (path === '/api/social/lookup' && req.method === 'GET') {
      const q = url.searchParams.get('q') || '';
      const includeDev = canAccessDevAccounts(req, url);
      const hit = findHouseByQuery(q, includeDev);
      if (!hit) return reply( 404, { ok: false, error: '没找到这间小屋，核对一下门牌号（如 #A1B2C3）或小屋名字哦' });
      return reply( 200, {
        ok: true,
        house: {
          code: hit.houseCode,
          houseCode: hit.houseCode,
          houseName: hit.houseName,
          address: hit.address,
          lockArgs: hit.lockArgs,
          lock: hit.lock,
        },
      });
    }

    if (path === '/api/social/house' && req.method === 'GET') {
      const targetLockArgs = normLock(url.searchParams.get('lockArgs'));
      if (!targetLockArgs) return reply( 400, { ok: false, error: '缺少小屋标识' });
      const includeDev = canAccessDevAccounts(req, url);
      const house = listAllKnownHouses(includeDev).find((h) => h.lockArgs === targetLockArgs);
      if (!house) return reply( 404, { ok: false, error: '这间邻居小屋暂时没开门' });

      let cats = [];
      try {
        const rawCats = await getHouseCats(CKB_RPC, house.lock);
        cats = rawCats.map((c) => ({
          dna: Array.from(c.dna),
          generation: c.generation,
          birthHeight: String(c.birthHeight),
          cooldownEnd: String(c.cooldownEnd),
          breedCount: c.breedCount,
          raw: Array.from(c.raw || []),
          parentA: Array.from(c.parentA),
          parentB: Array.from(c.parentB),
          nickname: c.nickname,
          capacity: String(c.capacity),
          typeArgs: c.typeArgs,
          outPoint: { txHash: c.outPoint.txHash, index: Number(c.outPoint.index) },
          blockNumber: c.blockNumber,
        }));
      } catch (e) {
        return reply( 502, { ok: false, error: `读取邻居小屋失败: ${e.message}` });
      }

      const st = loadSocialState();
      const ps = st.players[targetLockArgs] || {};
      return reply( 200, {
        ok: true,
        house: {
          code: house.houseCode,
          houseCode: house.houseCode,
          houseName: house.houseName,
          lockArgs: house.lockArgs,
          lock: house.lock,
          pawCount: ps.pawCount || 0,
          activeWindowTheme: ps.activeWindowTheme || 'default',
          pinnedCats: ps.pinnedCats || [],
          guestbook: (ps.guestbook || []).slice(0, 15),
          joinedAt: ps.joinedAt || house.joinedAt,
        },
        cats,
      });
    }

    if (path === '/api/social/visit' && req.method === 'POST') {
      // F-08 防线：对串门接口增加 IP 限流与单日单目标频控，防止刷爆邻居留言板与爪印计数
      if (typeof checkIpRateLimit === 'function' && typeof clientIp === 'function') {
        const lim = checkIpRateLimit('social_visit', clientIp(req), { maxHits: 20, windowMs: 60_000 });
        if (!lim.ok) return reply(429, { ok: false, error: lim.error });
      }
      const body = await readJsonBody(req);
      const actor = resolveActor(req, url, body);
      if (!actor) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      const targetLockArgs = normLock(body.targetLockArgs);
      if (!targetLockArgs || targetLockArgs === actor.lockArgs) {
        return reply( 400, { ok: false, error: '去邻居家串门才能留爪印哦' });
      }
      // AUD-08 / AUD-09：只允许串门真实已知小屋，防止任意字符串膨胀 social-state.json 与刷每日任务
      const includeDev = canAccessDevAccounts(req, url);
      const targetHouse = listAllKnownHouses(includeDev).find((h) => h.lockArgs === targetLockArgs);
      if (!targetHouse) {
        return reply(404, { ok: false, error: '找不到这间邻居小屋哦' });
      }
      const note = sanitizeNote(body.note, 60);

      const out = await withSocialState((st, markDirty) => {
        const self = ensurePlayer(st, actor.lockArgs, actor.joinedAt);
        const today = todayKey();
        if (!self.visitTargetsDaily || self.visitTargetsDaily.date !== today) {
          self.visitTargetsDaily = { date: today, counts: {} };
        }
        const prevToday = Number(self.visitTargetsDaily.counts[targetLockArgs] || 0);
        if (prevToday >= 2) {
          return { code: 429, error: '今天已经在这间邻居小屋留过爪印和留言啦，明天再来串门吧' };
        }
        self.visitTargetsDaily.counts[targetLockArgs] = prevToday + 1;

        const target = ensurePlayer(st, targetLockArgs);
        target.pawCount = (target.pawCount || 0) + 1;
        const entry = {
          id: uid('gb'),
          fromLockArgs: actor.lockArgs,
          fromName: actor.houseName,
          type: note ? 'note' : 'paw',
          note: note || '来撸了撸你家的小猫，留下了一颗软软的小爪印 🐾',
          at: Date.now(),
        };
        target.guestbook.unshift(entry);
        if (target.guestbook.length > 30) target.guestbook.length = 30;
        ensureDailyStats(self).visitCount += 1;
        markDirty();
        return { ok: true, pawCount: target.pawCount, entry, dailyReward: dailyRewardPayloadOf(self) };
      });
      if (!out.ok) return reply(out.code || 429, { ok: false, error: out.error });

      return reply( 200, out);
    }

    if (path === '/api/social/daily-reward' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const actor = resolveActor(req, url, body);
      if (!actor || !actor.lock) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      if (dailyRewardInFlight.has(actor.lockArgs)) {
        return reply( 429, { ok: false, error: '暖心日常奖正在发放中，请稍等几秒哦' });
      }

      // 原子预占当日领奖资格并立即落盘，消除发币广播后、写盘前进程崩溃导致的重复发钻窗口
      dailyRewardInFlight.add(actor.lockArgs);
      const today = todayKey();
      try {
        const pre = await withSocialState((st, markDirty) => {
          const p = ensurePlayer(st, actor.lockArgs, actor.joinedAt);
          const status = dailyRewardPayloadOf(p);
          if (status.claimedToday || p.dailyRewardPendingDate === today) {
            return {
              ok: false,
              code: 429,
              error: '今天的暖心日常奖已经领过或正在发放中，明天 0 点后再来吧',
              dailyReward: status,
            };
          }
          if ((p.dailyRewardCount || 0) >= DAILY_REWARD_MAX_COUNT) {
            return {
              ok: false,
              code: 429,
              error: `本账号累计暖心日常奖领取已达上限（最多 ${DAILY_REWARD_MAX_COUNT} 次）`,
              dailyReward: status,
            };
          }
          if (!status.eligible) {
            return {
              ok: false,
              code: 400,
              error: `还差一点点：今天需要陪伴小猫 ${status.careCount}/${status.careTarget} 次，并去邻居家串门 ${status.visitCount}/${status.visitTarget} 次`,
              dailyReward: status,
            };
          }
          p.dailyRewardPendingDate = today;
          markDirty();
          return { ok: true };
        });
        if (!pre.ok) {
          return reply(pre.code, { ok: false, error: pre.error, dailyReward: pre.dailyReward });
        }

        let txHash;
        try {
          ({ txHash } = await fundPlayerAddress(CKB_RPC, actor.lock, DAILY_REWARD_CKB, {
            splits: 2,
            waitConfirm: true,
          }));
        } catch (fundErr) {
          // 广播前失败安全回滚预占标记，允许玩家重试
          await withSocialState((st, markDirty) => {
            const p = ensurePlayer(st, actor.lockArgs, actor.joinedAt);
            if (p.dailyRewardPendingDate === today) {
              delete p.dailyRewardPendingDate;
              markDirty();
            }
          });
          throw fundErr;
        }

        const updated = await withSocialState((st, markDirty) => {
          const p = ensurePlayer(st, actor.lockArgs, actor.joinedAt);
          p.lastDailyRewardDate = today;
          delete p.dailyRewardPendingDate;
          p.dailyRewardCount = (p.dailyRewardCount || 0) + 1;
          markDirty();
          return dailyRewardPayloadOf(p);
        });
        return reply(200, {
          ok: true,
          txHash,
          diamonds: Number(DAILY_REWARD_CKB / DIAMOND_CKB),
          dailyReward: updated,
        });
      } finally {
        dailyRewardInFlight.delete(actor.lockArgs);
      }
    }

    if (path === '/api/social/gift' && req.method === 'POST') {
      if (typeof checkIpRateLimit === 'function' && typeof clientIp === 'function') {
        const lim = checkIpRateLimit('social_gift', clientIp(req), { maxHits: 20, windowMs: 60_000 });
        if (!lim.ok) return reply(429, { ok: false, error: lim.error });
      }
      const body = await readJsonBody(req);
      const actor = resolveActor(req, url, body);
      if (!actor) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      const toLockArgs = normLock(body.toLockArgs);
      if (!toLockArgs || toLockArgs === actor.lockArgs) {
        return reply( 400, { ok: false, error: '请选择有效的收礼邻居小屋' });
      }
      const includeDev = canAccessDevAccounts(req, url);
      const targetHouse = listAllKnownHouses(includeDev).find((h) => h.lockArgs === toLockArgs);
      if (!targetHouse?.lock) {
        return reply(404, { ok: false, error: '找不到这间收礼邻居小屋哦' });
      }
      const rawDna = String(body.dnaHex || '').trim();
      if (!HEX32_RE.test(rawDna)) {
        return reply(400, { ok: false, error: '礼盒小猫 DNA 格式非法' });
      }
      const normDna = rawDna.replace(/^0x/i, '').toLowerCase();
      const txHash = String(body.txHash || '').trim().toLowerCase();
      if (!TXHASH_RE.test(txHash)) {
        return reply(400, { ok: false, error: '缺少合法的链上送猫交易哈希' });
      }

      // MEDIUM-1 防线：链上核验送猫交易真实存在、输出官方猫给收礼方、且该猫确由发起方 actor.lock 转出，防止冒充与历史交易重放
      let matchedCat = null;
      if (typeof ckbRpc === 'function' && CKB_RPC) {
        let cfg = null;
        try {
          cfg = typeof readRawDevnetConfig === 'function' ? readRawDevnetConfig() : null;
        } catch {
          cfg = null;
        }
        const txInfo = await ckbRpc(CKB_RPC, 'get_transaction', [txHash]).catch(() => null);
        const status = txInfo?.tx_status?.status;
        if (!txInfo?.transaction || !['pending', 'proposed', 'committed'].includes(status)) {
          return reply(400, { ok: false, error: '链上查不到该送猫交易，无法寄出礼盒' });
        }
        const outs = txInfo.transaction.outputs || [];
        const outsData = txInfo.transaction.outputs_data || [];
        let matchedOutType = null;
        for (let i = 0; i < outs.length; i++) {
          const o = outs[i];
          const l = o?.lock;
          if (
            String(l?.code_hash || '').toLowerCase() !== String(targetHouse.lock.codeHash || '').toLowerCase() ||
            String(l?.hash_type || '').toLowerCase() !== String(targetHouse.lock.hashType || '').toLowerCase() ||
            normLock(l?.args) !== toLockArgs
          ) {
            continue;
          }
          if (cfg?.cat?.codeHash && !isOfficialCatType(o.type, cfg.cat.codeHash, cfg.config?.scriptHash)) {
            continue;
          }
          const dec = decodeCat(outsData[i] || '0x');
          if (!dec) continue;
          const decDna = Array.from(dec.dna, (b) => b.toString(16).padStart(2, '0')).join('');
          if (decDna === normDna) {
            matchedCat = dec;
            matchedOutType = o.type;
            break;
          }
        }
        if (!matchedCat || !matchedOutType) {
          return reply(400, { ok: false, error: '送猫交易中未找到发往该好友的对应官方小猫，已拒绝伪造礼盒' });
        }
        // 核验该只小猫在本次交易中确实由 actor.lock 作为输入转出，阻止拿受害者自己的孵化/买猫/改名交易冒充送礼
        const txInputs = Array.isArray(txInfo.transaction.inputs) ? txInfo.transaction.inputs.slice(0, 64) : [];
        const prevTxCache = new Map();
        let ownedBySender = false;
        for (const inp of txInputs) {
          const po = inp?.previous_output;
          const prevHash = String(po?.tx_hash || '').toLowerCase();
          if (!TXHASH_RE.test(prevHash) || po?.index == null) continue;
          let prevTx = prevTxCache.get(prevHash);
          if (prevTx === undefined) {
            prevTx = await ckbRpc(CKB_RPC, 'get_transaction', [prevHash]).catch(() => null);
            prevTxCache.set(prevHash, prevTx);
          }
          const prevIdx = Number(BigInt(po.index));
          const prevOut = prevTx?.transaction?.outputs?.[prevIdx];
          if (!prevOut) continue;
          const pl = prevOut.lock;
          const lockMatches = actor.lock
            ? String(pl?.code_hash || '').toLowerCase() === String(actor.lock.codeHash || '').toLowerCase() &&
              String(pl?.hash_type || '').toLowerCase() === String(actor.lock.hashType || '').toLowerCase() &&
              normLock(pl?.args) === actor.lockArgs
            : normLock(pl?.args) === actor.lockArgs;
          if (!lockMatches) continue;
          const pt = prevOut.type;
          if (
            pt &&
            String(pt.code_hash || '').toLowerCase() === String(matchedOutType.code_hash || '').toLowerCase() &&
            String(pt.hash_type || '') === String(matchedOutType.hash_type || '') &&
            String(pt.args || '').toLowerCase() === String(matchedOutType.args || '').toLowerCase()
          ) {
            ownedBySender = true;
            break;
          }
        }
        if (!ownedBySender) {
          return reply(403, { ok: false, error: '该送猫交易的小猫并非由你的小屋转出，已拒绝伪造礼盒' });
        }
      }

      const giftRes = await withSocialState((st, markDirty) => {
        // MEDIUM-1 防线：同一笔链上送猫 txHash 只允许生成 1 个礼盒，杜绝历史交易重放刷屏
        const dupTx = st.gifts.some((g) => String(g.txHash || '').toLowerCase() === txHash);
        if (dupTx) {
          return { error: '这笔送猫交易已经寄出过礼盒啦，请勿重复提交', status: 409 };
        }
        // MED-3 防线：限制单账号未拆礼盒数量，并优先淘汰已拆礼盒，防止刷屏挤出他人未拆礼盒
        const ownUnopened = st.gifts.filter(
          (g) => !g.openedAt && normLock(g.fromLockArgs) === actor.lockArgs,
        ).length;
        if (ownUnopened >= 20) {
          return { error: '你寄出的待拆礼盒已达上限（最多 20 个），请等好友拆开后再送哦', status: 429 };
        }
        const item = {
          id: uid('gf'),
          fromLockArgs: actor.lockArgs,
          fromName: actor.houseName,
          toLockArgs,
          toName: sanitizeNote(body.toName || targetHouse.houseName, 20) || '好朋友',
          dnaHex: '0x' + normDna,
          catName: sanitizeNote(matchedCat?.nickname || body.catName, 16) || '小猫',
          generation: matchedCat
            ? matchedCat.generation
            : Math.max(0, Math.min(65535, Number(body.generation || 0) || 0)),
          message: sanitizeNote(body.message, 80) || '把这只超级可爱的小猫送给你，愿它每天陪你开心！',
          wrapStyle: sanitizeNote(body.wrapStyle, 16) || 'sakura',
          txHash,
          createdAt: Date.now(),
          openedAt: 0,
        };
        st.gifts.unshift(item);
        if (st.gifts.length > 200) {
          const unopened = st.gifts.filter((g) => !g.openedAt);
          const opened = st.gifts.filter((g) => Boolean(g.openedAt));
          st.gifts = [...unopened, ...opened].slice(0, 200);
        }
        markDirty();
        return { item };
      });
      if (giftRes.error) return reply(giftRes.status || 429, { ok: false, error: giftRes.error });

      return reply( 200, { ok: true, gift: giftRes.item });
    }

    if (path === '/api/social/gift/open' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const actor = resolveActor(req, url, body);
      if (!actor) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      const id = String(body.id || '');
      await withSocialState((st, markDirty) => {
        const g = st.gifts.find((x) => x.id === id && normLock(x.toLockArgs) === actor.lockArgs);
        if (g && !g.openedAt) {
          g.openedAt = Date.now();
          markDirty();
        }
      });
      return reply( 200, { ok: true });
    }

    if (path === '/api/social/adopt/record' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const actor = resolveActor(req, url, body);
      if (!actor) return reply( 401, { ok: false, error: '请先进入你的小屋' });

      const txHash = String(body.txHash || '').trim().toLowerCase();
      const out = await withSocialState((st, markDirty) => {
        const p = ensurePlayer(st, actor.lockArgs, actor.joinedAt);
        if (txHash && p.adoptedTxs.includes(txHash)) {
          return { adoptCount: p.adoptCount };
        }
        p.adoptCount = (p.adoptCount || 0) + 1;
        if (txHash) {
          p.adoptedTxs.unshift(txHash);
          if (p.adoptedTxs.length > 100) p.adoptedTxs.length = 100;
        }
        markDirty();
        return { adoptCount: p.adoptCount };
      });
      return reply( 200, { ok: true, ...out });
    }
    return false;
  };
}
