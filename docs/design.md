# CellCat — 基于 Nervos CKB 的链上基因猫

> 一句话：**每一只猫都是一个真实的 CKB Cell，基因算法是不可篡改的合约，猫本身由 CKB 容量背书 —— 你可以把它熔回成钱。**
>
> 状态：设计草案 v0.1（2026-11-20）
> 代号：CellCat（细胞猫）／ 仓库 `ckbKitty`

---

## 0. 为什么这件事值得在 CKB 上做

CryptoKitties 的核心从来不是"猫是 NFT"，而是三件事：**可验证的基因算法、稀缺性规则、以及对规则的信任**。这三件事在 CKB 上能做得比以太坊更彻底，因为 CKB 有三条别处没有的性质：

| 能力 | 说明 | 对游戏的意义 |
|---|---|---|
| **容量即价值（1 CKB = 1 byte）** | Cell 占用的 capacity 是锁定的真实资产，`capacity` 恒定守恒 | **猫有地板价**：一只猫 = 它占的 CKB，随时"熔猫"取回。CryptoKitties 从来没有地板价 |
| **资产即所有权** | 资产的锁由持有者私钥控制，合约无法没收 | 游戏方跑路/被黑，猫依然是你的；合约升级也无法偷猫 |
| **零手续费收/转** | 预留 capacity margin 后，收猫、转猫不需要接收方有 CKB | 送猫给新人 = 真的零门槛，Web2 级体验 |
| **Passkey 钱包（JoyID）** | 无种子词，指纹/FaceID 签名，还能用 BTC/EVM 地址玩 | 打开网页就玩，不需要装插件钱包 |

再加上 CKB 的经济学特性：**算力几乎不计费，存储才计费**。基因算法可以完整地跑在链上（几千 cycles，费用≈0），而每只猫只需要存 32 字节 DNA —— 不需要把图片塞进链里。这正好是 DOB「DNA + Pattern + Decoder」的哲学：**存最少的数据，用共享的渲染器画出无限的花色**。

---

## 1. 玩法设计

### 1.1 核心循环

```
   领养创世猫 ──► 养猫（喂食/改名） ──► 配对繁殖 ──► 猫蛋（等待孵化）
        ▲                                   │              │
        │                                   ▼              ▼
        └──────── 市场交易 ◄──────────── 新猫诞生（基因交叉+变异）
                                            │
                                            └──► 熔猫（取回 CKB 容量，猫消失）
```

四个动词：**领养、繁殖、交易、熔猫**。MVP 只做这四个，其余全部砍掉。

### 1.2 基因

- **DNA = 32 字节**，每个字节是一个基因座（locus）：高 4 位 = **显性等位基因**（决定外观），低 4 位 = **隐性等位基因**（不显示，但会遗传给后代）。
- 32 个基因座对应 32 个属性（体型、毛色、花纹、眼睛、耳朵、尾巴、爪子、嘴、胡须、角、翅膀、光环、背景、配饰、尾巴尖、瞳色……），每个属性 16 种取值。
- 组合空间 ≈ 16^64，实际不重复；且 DNA 里混入双亲 outpoint，杜绝"撞基因"。

**显性/隐性是整个经济系统的发动机**：两只看起来很普通的猫，可能各自携带稀有的隐性基因，生出"惊喜"。这让"配种"从简单叠加变成信息博弈 —— 这也是 CryptoKitties 最耐玩的部分。

### 1.3 世代与冷却

| 世代 | 冷却（块数） | 约合时间 | 说明 |
|---|---|---|---|
| Gen 0 | 60 | ~8 分钟 | 创世猫，限量 |
| Gen 1-3 | 120 | ~16 分钟 | |
| Gen 4-7 | 480 | ~1 小时 | |
| Gen 8+ | 1440 | ~3 小时 | 上限 |

- 冷却实现为 CKB 原生绝对块高 `since` + `FLAG_COOLDOWN_PENDING`（`CatData.flags` bit 0）锚定上次繁殖上链的真实块高，**由共识层强制**，不信任客户端传的 tip，彻底防历史块高绕过冷却。
- 每只猫**终身最多繁殖 8 次**（`breed_count`），抑制无限通胀，同时让"老猫"自然退出流通。
- 冷却越长、代数越高，繁殖费越贵 → 天然的通胀刹车。

### 1.4 猫蛋（Egg）—— 为什么需要它

繁殖不能一步完成，因为**链上无法拿到"当前区块"的哈希**做随机数（脚本读不到自己所在区块）。所以拆两步：

1. `breed`：消耗双亲 → 生成 **猫蛋 Cell**（记录父母 DNA、孵化高度 `H`、以及双亲的冷却更新）。
2. `hatch`（区块高度 ≥ H 之后）：消耗猫蛋 → 用**高度为 H 的区块头**做熵 → 计算出小猫 DNA → 生成 Cat Cell。

好处：
- **真随机且不可操控**：H 的哈希在玩家提交 `hatch` 之前就已经确定，玩家无法挑选有利结果；矿工要作恶需控制 H 区块且能预测自己被选中打包，成本远高于收益。
- **产品上更好玩**：猫蛋本身是可交易资产（"卖一只怀孕的猫"），孵化前有期待感，天然是社交/直播素材。
- 猜测成本 = 一次繁殖费，想"洗"稀有基因只能一胎一胎付费，等价于抽卡定价。

### 1.5 熔猫（Melt）

猫蛋本身是独立 Cell（双亲猫没有"怀孕"状态，仅处于繁殖冷却期），任何猫都可以被主人"熔掉"，Cell 被消费，capacity 全额退回主人钱包。这是 CKB 独有的机制：

- 给每只猫一个**硬地板价**（= Cell capacity × CKB 价格）；
- 给整个系统一个**通缩阀门**：猫太多、太便宜时，熔猫套利会自然减少供给；
- 让"猫"同时是收藏品和**储值凭证**（"养猫即存钱"）。

> 注意：CKB 的 capacity 是守恒的，**不存在"销毁 CKB"**。所有"燃烧"类设计只能落在 xUDT 上，或者把 CKB 转到金库。这一点会直接影响经济模型（见 §5）。

---

## 2. 链上资产模型

### 2.1 Cell 一览

| Cell | 类型脚本 | 可变 | 作用 |
|---|---|---|---|
| **CatCell** | `cat-type`（Type ID） | ✔ 部分字段 | 一只活猫：DNA + 状态 + 所有者 |
| **EggCell** | `egg-type`（Type ID） | ✘ | 一枚猫蛋：父母 DNA + 孵化高度 |
| **GeneLib** | 无（code cell） | ✘ | 渲染/基因算法参考实现（可选，供 dob-render 使用） |
| **ConfigCell** | `type_id` | 可治理 | 费用、上限、冷却表等参数（可升级） |
| ~~SaleCell~~ | 用 `sale-lock` 代替 | — | 挂单不需要额外 Cell（见 §3.5） |

### 2.2 CatCell

```
capacity: ~250 CKB
lock:     owner_lock | sale_lock | ...
type:     CAT_TYPE  args = type_id(32B)
data (134 bytes, 纯手写字节布局，见 contracts/cat-type/src/main.rs):
  off   0  version      u8      = 1
  off   1  dna          [u8;32]  基因
  off  33  generation   u16     代数
  off  35  birth_height u64     出生区块
  off  43  cooldown_end u64     可再次繁殖的 since 值
  off  51  breed_count  u16     已繁殖次数
  off  53  parent_a     [u8;32] 父：outpoint 哈希（创世为 0）
  off  85  parent_b     [u8;32] 母：outpoint 哈希
  off 117  flags        u8      bit0=FLAG_COOLDOWN_PENDING（繁殖后冷却待锚定），其余位保留
  off 118  nickname     [u8;16] 可选，UTF-8
```

**不可变字段**：`dna`、`generation`、`parent_a/b`、`birth_height`（出生即定型）。
**可变字段**：`cooldown_end`、`breed_count`、`flags`、`nickname`、`lock`（转移）。
**可增长**：`capacity`（喂食 = 加容量 = 加地板价值）。

### 2.3 EggCell（已实现）

```
capacity: ~250 CKB
type:     EGG_TYPE  args = [type_id 32][cat_type_code_hash 32]
data (147 bytes):
  off   0  version      u8     = 1
  off   1  dna_a        [u8;32] 父本 DNA
  off  33  dna_b        [u8;32] 母本 DNA
  off  65  hatch_height u64     孵化高度（孵化时由 cat-type 强制 >= 蛋上链真实块高 + hatch_delay）
  off  73  parent_a     [u8;36] 父猫完整 outpoint（tx_hash + index）
  off 109  parent_b     [u8;36] 母猫完整 outpoint
  off 145  generation   u16     双亲代数（子代 = +1）
```

**跨脚本互相引用用的是 code hash（二进制数据的哈希），不是 script hash。**
因为 script hash 里含 args，而两边 args 又要互相写对方的哈希 —— 用 script hash
就成了哈希环，永远算不出来。

### 2.5 ConfigCell（已实现）

经济参数不写在合约里，放在一个 Cell 里，合约通过 **cell dep** 读它：

```text
data (24 bytes):
  0     version u8 = 1
  1..3  max_breed u16        每只猫终身繁殖上限
  3..7  cooldown_base u32    基础冷却（块）
  7..11 cooldown_step u32    每多少代冷却翻倍
  11..19 breed_fee u64       繁殖费（shannon）
  19..23 hatch_delay u32     最短孵化延迟（块）
  24..56 treasury_lock_hash   繁殖费收款地址（可选，全 0 表示不收费）
```

- `config-type` args = `[type_id 32][governance_lock_hash 32]`；
  创建任何人可做，**修改必须有治理 lock 的 input**。
- cat/egg 的 args 里带 `config_type_hash`，脚本只认这一个 Cell，
  换不掉也伪造不了（type hash 对不上就不是 config）。
- **繁殖费在链上强制**：egg-type 要求交易里有一个 output 付给 treasury，容量 ≥ `breed_fee`。
- `cooldown(gen) = base × 2^(gen / step)`，上限 64 倍 —— 这段逻辑在导出的
  `Config::cooldown_for()` 里，前端也照抄一份用于预览。

改数值只需要一笔交易；合约部署后不用再动。

### 2.6 脚本清单

| 脚本 | 语言 | 职责 |
|---|---|---|
| `cat-type` | Rust (ckb-std) | 状态机：铸造必须来自创世/孵化；DNA 出生后不可改；繁殖次数上限；转移只允许改 lock |
| `egg-type` | Rust | 创建时校验双亲合法（冷却已过、未达上限、双方签名）；孵化时校验高度与熵 |
| `gene`（库 crate） | Rust `no_std` + `std` | `derive(parent_a, parent_b, seed) -> dna`，同时编译进脚本和索引器 |
| `sale-lock` | Rust | 挂单：任何人可消费，条件是向卖家 lock 支付 ≥ 价格 |
| `config-type` | Rust | 治理参数 Cell，只允许多签修改 |

> ⚠️ **实现约束（踩过的坑）**：CKB-VM 的 ISA 只有 `IMC`（V0/V1/V2 都不含 A 扩展），
> 而 rustc 的 `riscv64imac` 目标带 A。只要依赖 `ckb-types`，它拉进来的 `bytes`
> 就会让产物里出现 `amoadd.d`，上链直接 `InvalidInstruction`。
> 所以 `cat-type` 完全不碰 molecule / ckb-types，只用 `ckb_std::syscalls`
> 的裸接口 + 手写字节解析；`GroupInput/GroupOutput` 也顺带免掉了自己算 type hash。

**校验哲学（CKB 范式）**：链下算，链上验。但基因算法只有几千 cycles，**直接在脚本里重算**最省事也最安全 —— 客户端只需要交父母和 header dep，不需要交结果，连"作弊"的空间都没有。

### 2.4 真实的成本

- 1 CKB = 1 byte。CatCell ≈ 200 CKB；EggCell ≈ 150 CKB。
- 若把 4KB 的 PNG 存进猫里 → 4000+ CKB/只。**所以猫不存图**：存 32 字节 DNA，用共享渲染器画图。这条决策决定了整个经济模型能不能成立。
- 创世 10,000 只猫 ≈ 2,000,000 CKB ≈ 全网容量的极小一部分，可接受。

---

## 3. 关键交易

### 3.1 领养创世猫（Adopt）

```
inputs : 用户 CKB cells（≥ CAT_CAPACITY + genesis_fee）
outputs: CatCell{ dna = genesis(first_input_tx_hash), generation = 0, parents = 0 }
         [可选费用输出: 付给 ConfigCell.treasury >= ConfigCell.genesis_fee]
```

- 链上由 `cat-type::check_genesis` 校验 `dna == genesis(首输入 outpoint tx_hash)`，并读取 64 字节 `ConfigCell` 里的 `genesis_fee`：
  - 测试网/冷启动阶段可配 `genesis_fee = 0`（免费领养，仅付 Cell 押金，前端/服务端可配合每号免费额度引导）；
  - 主网通过治理交易调高 `genesis_fee`，由共识层强制向 `treasury` 付费，防止零成本无限铸造 Gen 0。

### 3.2 繁殖（Breed）

```
inputs : CatCell(A) (since >= real_cooldown_end_A), CatCell(B) (since >= real_cooldown_end_B)
outputs: CatCell(A') (breed_count + 1, flags |= FLAG_COOLDOWN_PENDING)
         CatCell(B') (breed_count + 1, flags |= FLAG_COOLDOWN_PENDING)
         EggCell{ dna_a=A.dna, dna_b=B.dna, hatch_height, parent_a=outpoint(A), parent_b=outpoint(B), generation=max(gen_A,gen_B) }
         [费用输出: 付给 ConfigCell.treasury >= ConfigCell.breed_fee]
header : 若 A 或 B 带有 FLAG_COOLDOWN_PENDING，携带其上链区块头供共识校验真实冷却起点
```

`egg-type` 校验：
- 交叉校验输出猫 A'、B' 必须存在，且 `next.breed_count == prev.breed_count + 1`、`next.flags` 置位 `FLAG_COOLDOWN_PENDING`；
- A、B 的 `breed_count < ConfigCell.max_breed`，且 input `since` 必须为绝对区块号并 `>= real_cooldown_end`（带 pending 标志时按 `input_header_number + cooldown_for(gen)` 锚定）；
- 蛋里的 `parent_a/b`、`dna_a/b`、`generation` 必须与两只输入猫严格一致（防自交、防伪造父母 DNA/代数）；
- 费用输出正确（金额查 `ConfigCell.breed_fee`）。

### 3.3 孵化（Hatch）

```
inputs : EggCell
outputs: CatCell{ dna = derive(egg.dna_a, egg.dna_b, seed), generation = egg.generation + 1 }
header : dep #1 = 蛋上链所在区块头（共识校验 egg_block_num）
         dep #2 = 高度 == egg.hatch_height 的区块头
seed   = parent_hash[i] ^ nonce[i % 16]（高度 H 的区块头；nonce 是 Uint128）
```

`cat-type` 校验：
- 输入中存在 `egg-type` Cell；
- 通过 `load_header(..., egg_index, Source::Input)` 读取蛋被矿工打包上链的真实块高 `egg_block_num`，强制 `egg.hatch_height >= egg_block_num + ConfigCell.hatch_delay`（彻底堵死生蛋时填历史块高洗基因）；
- DNA、代数、父母字段与蛋内记录完全一致。

### 3.4 喂食 / 改名（Feed / Rename）

只允许改 `nickname`、`flags` 和 capacity。喂食就是**往 Cell 里转 CKB**：capacity ↑ → 熔猫返还 ↑ → 猫更"重"。这是零成本的储值玩法，也是留存钩子。

### 3.5 挂单交易（已实现：sale-lock，不需要托管合约）

挂单 = 把猫 Cell 的 lock 换成 `sale-lock`：

```
args = [owner_lock_hash 32][price u64 LE 8]

解锁条件（满足其一）：
  ① 成交：∃ output，其 lock_hash == owner_lock_hash 且 capacity ≥ price
  ② 撤单：∃ input，其 lock_hash == owner_lock_hash（卖家自己签名花了一个 cell）
```

- 挂单、撤单、成交都不需要市场合约托管资金；**成交是原子的**。
- 撤单靠"交易里出现卖家 lock 的 input"来判定 —— 输入必须签名，伪造不了。
- 版税只能在这里强制（加一条"协议费输出"规则）；**P2P 直接转账无法收版税** —— 这是链上交易的真实边界，不要在经济模型里假设有二级市场税。
- 链上索引与核验：`web/chain.js` 提供 `listMarketListings`（通过 CKB Indexer `get_cells` `prefix` 模式扫全链 `sale-lock` 猫 Cell），`scripts/serve.mjs` 的 `/listings` 基于链上扫描无状态重建并校准价格，`web/tx-builder.js` 在买家构造买入交易前二次核验链上 `sale-lock` args 的卖家哈希与价格。

### 3.6 授权繁育（v2）

新增 `auth-type` Cell：`{ cat_id, grantee_lock_hash, uses_left, expires_since }`。`egg-type` 允许"猫的主人签名"或"存在有效授权 Cell"二者之一。

---

## 4. 基因算法

```rust
// crates/gene/src/lib.rs  —— 同一份代码编译进脚本(RISC-V)与索引器(x86)
pub fn derive(a: &[u8; 32], b: &[u8; 32], seed: &[u8; 32]) -> [u8; 32] {
    let mut out = [0u8; 32];
    for i in 0..32 {
        let pick_b = (seed[i % 32] >> (i % 8)) & 1 == 1;
        let (dom_src, rec_src) = if pick_b { (b, a) } else { (a, b) };

        let mut dom = dom_src[i] >> 4;          // 显性来自一方
        let rec = rec_src[i] & 0x0f;            // 隐性来自另一方
        if seed[(i + 11) % 32] & 0x07 == 0 {    // 12.5%：显性位取对方隐性
            dom = rec;
        }
        if seed[i] == 0x00 {                    // 1/256 变异
            dom ^= seed[(i + 7) % 32] & 0x0f;
        }
        out[i] = (dom << 4) | rec;
    }
    out
}
```

要点：
- **纯函数、无隐式状态**，同输入必得同输出 → 任何人可复现、可审计。
- 上链成本：32 轮循环 ≈ 数千 cycles，交易手续费忽略不计。
- Rust 与 TypeScript 各一份实现，**用共享测试向量（`fixtures/genes.txt`）做一致性测试**：前端"预演后代"必须和链上结果逐字节一致，否则玩家会看到错误的预测。

> W1 已落地：`crates/gene`（Rust，no_std）与 `web/gene.js`（JS）逐字节等价，
> `node scripts/parity.mjs` 生成 82 条向量，`cargo test` 逐条比对，外加基因座权重表的 FNV 校验和。

**渲染**：`dna[i] >> 4` → 第 i 层贴图索引。MVP 用 32 层图层（每层 16 变体），PNG 放 CDN，链上只存映射表的哈希；v2 换成链上 SVG 渲染器（DOB/1 风格），做到"图形也是算出来的"。

---

## 5. 经济系统

### 5.1 费用结构（一次繁殖）

| 流向 | 比例 | 说明 |
|---|---|---|
| 幼猫容量储备 | 40% | 直接注入新生 Cat Cell 的 capacity → **每只猫出生自带真实价值** |
| 协议金库 | 45% | 团队/运营/回购，多签控制 |
| 推荐人 | 15% | 邀请返佣，冷启动用 |

> CKB 不能"烧"，所以不做燃烧；改成"注入幼猫"，效果更好 —— 越繁殖，场内总抵押越高。

### 5.2 定价曲线

```
breed_fee(gen) = base_fee × 2^(gen / 6)
```
`base_fee` 存在 ConfigCell，按主网 CKB 价格校准到"一次繁殖 ≈ 0.5–2 美元"。

### 5.3 v2：猫粮（MEOW，xUDT）

- 用途：加速孵化、重置冷却、改名、解锁特殊基因位、盲盒。
- **可燃烧**（xUDT 可以真烧）→ 这才是真正的通缩阀门。
- 获取：活跃度、创世空投、市场手续费分成。
- MVP 不做好 —— 没有足够深的玩法支撑代币，先做产品。

### 5.4 反通胀

1. 每猫终身 8 次繁殖上限；
2. 冷却随代数指数增长；
3. 费用随代数指数增长；
4. 熔猫地板价把价格托住；
5. 总量由 `breed_count` 上限 + 创世上限硬约束，全部在链上可验证。

---

## 6. 技术栈与仓库结构

```
ckbKitty/
├── contracts/
│   ├── cat-type/            # 核心状态机
│   ├── egg-type/            # 繁殖 / 孵化
│   ├── sale-lock/           # 挂单
│   └── config-type/         # 治理参数（可后置）
├── crates/
│   └── gene/                # 基因库：no_std + std 双用
├── tests/                   # ckb-testtool 集成测试（内存链）
├── frontend/                # Next.js + React + CCC + JoyID + Pixi/Phaser
├── indexer/                 # Node + SQLite/PG，扫链建索引 + REST
├── scripts/                 # 部署、参数初始化、冒烟测试
└── docs/
```

| 层 | 选型 |
|---|---|
| 合约 | Rust + `ckb-std`，target `riscv64imac-unknown-none-elf`，`ckb-script-templates` 脚手架（`make generate / build / test`） |
| 单元/集成测试 | `ckb-testtool`（内存链，毫秒级），每个脚本配 `#[test]` 场景矩阵 |
| 本地链 | `offckb` devnet（`offckb node`），一键部署 + 前端热改脚本地址 |
| 前端 | Next.js + `@ckb-ccc/connector-react`（内置 JoyID / MetaMask / OKX / UniSat） |
| 索引器 | Node + `@ckb-ccc/shell` 私钥/只读 client，`get_cells` 按 type 扫，落库 PG；**索引器只是缓存，任何时候都能从链重建** |
| 数据可视化 | 基因 → SVG，前端本地渲染；同一份 `gene` 逻辑用 WASM 复用 |

**为什么用自定义 Cell 而不是 Spore**：

| 方案 | 优点 | 缺点 |
|---|---|---|
| **自定义 Cell（推荐）** | 状态可变（冷却/次数/名字）、便宜、完全可控 | 非标准 NFT，通用钱包/市场不认 |
| Spore（DOB） | 生态兼容、任意 Spore 市场可交易、DOB/0 渲染器白嫖 | **不可变**，冷却/次数无处安放；双 Cell 会所有权漂移 |
| 双资产（Roadmap） | 出生时把 DNA 镜像成一个 Spore「血统证书」，兼顾收藏与玩法 | 复杂度高 |

**决策**：MVP 用自定义 Cell；v2 提供"铸造血统 Spore"的旁路（一次性、可选），让猫能在 Spore 生态里被展示和收藏，但不影响游戏状态。

---

## 7. 安全与风险

| 风险 | 影响 | 对策 |
|---|---|---|
| 合约漏洞（双花/凭空造猫） | 经济崩溃 | ckb-testtool 场景矩阵 + 第三方审计 + 上线前 Testnet 跑 2 周；创世期设单笔上限 |
| 随机数被矿工作恶 | 稀有基因被垄断 | 熵取"未来固定高度"的区块哈希，玩家不能挑；矿工攻击成本 >> 收益；监控异常孵化 |
| 索引器不可用 | 前端白屏 | 数据全在链上，索引器可无状态重建；准备公共只读索引 |
| 前端被篡改 | 钓鱼 | 前端开源 + 静态部署 + 合约地址硬编码校验 |
| 冷启动 | 没人玩 | 创世空投 + 邀请返佣 + 猫蛋直播/抽奖 + 与 Spore/JoyID 社区联动 |
| 合规 | 盲盒/抽卡在部分地区受限 | 不做付费盲盒；猫蛋是"已知父母的繁殖结果"，不是随机售卖 |
| 容量成本波动 | 铸造成本变化 | 费用与 CKB 价格解耦，参数放 ConfigCell 可调 |

**已知边界**（写在文档里，别自欺）：
- 链上只能证明"某个 header dep 存在"，不能证明它就是当前时间 —— 但孵化用的是固定高度，规避了这个问题。
- 版税只在 `sale-lock` 内可强制，P2P 转账无法收税。
- "全链"指游戏逻辑与资产在链上；索引器和前端是**只读缓存**，随时可替换。

---

## 8. 里程碑（约 9 周，单人全职）

| 周 | 交付 | 验收标准 |
|---|---|---|
| W1 | 基因库 + 前端渲染原型 | 输入两串 DNA，浏览器里画出两只猫和它们的后代 |
| W2-3 | `cat-type` + 创世铸造 + 转移 | ckb-testtool 全绿；devnet 上能从钱包领猫、转猫 |
| W4-5 | `egg-type` 繁殖/孵化 + 冷却 | 完整走通"繁殖 → 等 60 块 → 孵出小猫"，DNA 与前端预测一致 |
| W6 | indexer + "我的猫舍"页面 | 按地址列出猫、按属性筛选、家谱树 |
| W7 | `sale-lock` 市场 + 挂单/成交 | 原子成交、撤单、市场页可用 |
| W8 | Testnet 公测 + 参数调优 | 外部用户 ≥ 50，完成 100+ 次繁殖 |
| W9 | 审计/修 bug/主网部署 | 主网脚本部署、ConfigCell 初始化、前端切主网 |

**先做能跑的最小闭环，再做经济系统。** 顺序错了会浪费两个月。

---

## 9. 主网上线清单

1. 脚本部署（每个脚本一个 code cell，Type ID 锁定，私钥销毁）；
2. `ConfigCell` 初始化（费用表、创世上限、冷却表）；
3. 创世猫铸造合约白名单开启；
4. 索引器从 0 开始扫链；
5. 前端合约地址从环境变量注入 + 与链上 code hash 交叉校验；
6. 监控：孵化失败率、异常高频繁殖、金库余额、索引器延迟。

---

## 10. 后续可扩展（按优先级）

1. **繁育权授权/租赁** —— 让"名猫"可以出租配种，形成真实的猫舍经济。
2. **血统 Spore** —— 把每只猫的 DNA 铸成 Spore，进入更大的收藏生态。
3. **Fiber 微支付** —— 猫粮/打赏走 Fiber 通道，秒级、零手续费。
4. **猫舍（土地）** —— 有限的"猫舍" Cell，提升同舍猫的冷却速度，形成位置经济。
5. **对战/PVE** —— 用基因决定属性，参考 WarSpore 的"链下操作 + 链上一次性结算"模式。
6. **跨链展示** —— JoyID 已支持 BTC/EVM/Nostr 地址，猫可以挂在 BTC 地址上（CKB 是 Bitcoin 生态的一层）。
