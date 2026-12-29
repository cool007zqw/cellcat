# 美术资产历史

> 本文记录美术资产的历次迭代。旧资产已移出主仓库单独归档。
> 当前仓库只保留 `web/art5/`（游戏默认渲染器 `web/art5/cat.js`）和 `web/art2/cut/egg/`（猫蛋图）。

---

## 美术资产 v2（2026-11-20）

用 Gemini 桌面版重画的一整套猫素材，风格延续 v1 的奶油猫 + 深梅描边，但更圆更软。

- `web/art2/` —— 浏览页 `index.html`：29 个轴 × 16 个变体 = **464 张透明图**
- `assets_new/` —— 原始设定表、切图脚本、抠图脚本（见 `assets_new/README.md`）
- `web/art2/portrait.js` —— DNA → 立绘的确定性映射（`game.js` 的 `catArt()` 已接入）

```bash
node scripts/serve.mjs      # 然后打开 /art2/index.html
```

29 个轴和 `web/loci.js` 对齐：耳型、眼型、瞳孔、花纹、头饰、颈饰、角、翅膀、光环、
尾巴、表情、毛色、瞳色、胸毛、爪袜、猫蛋、体型、毛量、胡须、腮红、印记、尾尖、
星点、气场、背景、腹色、鼻型、眉、睫毛。

`web/art2/` 里还有两个页面：`card.html`（猫卡生成器，导出 1024×1360 PNG）和
`dna.html`（同一份 DNA → SVG 猫 + AI 立绘对照）。

**游戏里已经接入**：`game.js` 的 `catArt()` 默认用 art2 立绘（`portrait.js` 按
「有装饰 + 该等位基因稀有」挑一张），卡片、详情、繁育槽、集市、孵化揭晓全部走它；
在「我的 → 猫的形象」或详情页的按钮里可以一键切回程序化 SVG 线稿（存 localStorage）。

---

## 收藏卡图鉴 A（2026-11-22，Grok）

Grok 画的猫本身好看，但姿势散、边缘脏。按 CryptoKitties 的做法重做成一整套：

1. **一张底版**：`assets_new3/raw/base_cat.png` —— 正面端坐、左右对称、前爪并拢、
   等宽深梅描边、纯色平涂、真 alpha（1024²）。提示词里锁死四种颜色和"不要渐变/不要3D高光"。
2. **只换涂装**：每个变体都把底版作为参考图附给 Grok，要求「姿势、体型、头身比、尾巴走向、
   线宽不变，只改毛色/花纹/配饰」。变体不重画，所以剪影不变。
3. **质检门槛**：每张都要过
   - `RGBA` 且透明区 > 25%（真 alpha）
   - 与底版的剪影 IoU ≥ 0.84（帽子/角/光环这类外扩配饰会低一点）
4. **归一化**：按 bbox 缩放到高度 760、基线 950、水平居中，统一 1024 画布。

结果：`web/art4/` **36 只**，平均剪影 IoU **0.981**，全部同一姿势同一体型。
浏览页 `/art4/index.html`；游戏里「我的 → 收藏卡图鉴」和卡片立绘都用这套。

```bash
python assets_new3/grok_std.py        # 单张：附参考图 → 保存到指定路径
python assets_new3/build4.py          # 归一化 + 导出 PNG/WebP + manifest
python assets_new3/qa4.py             # 一致性报表（IoU + 主色数）
```

已知差距（离 CryptoKitties 还有多远）：现在的花纹是"模型自己在底版上涂"，
斑点/条纹位置不受控（个别会压到眼睛上）；配饰只有十几种简单款；也不是真正的图层叠色。
要再上一层，得做「一层一只部件」的资产（眼/嘴/花纹/配饰各一张透明图），那是下一步。

---

## 美术资产 v5（2026-11-22，基础数量对齐 CryptoKitties）

把 `web/art5/`（游戏默认图层渲染器）补齐并对齐 **CryptoKitties Gen-0 的 10 大基础视觉维度 × 每维度 16 基础变体**：

- **资产拆解与管线**：
  - `assets_v3/prepare_parts.py`：从 `assets_v3/base.png` 无缝拆离眼、嘴、腮红、耳、尾，生成干净躯干底猫 `base_clean.png` 并保留原 AI 五官/耳尾作为 `#00` 默认变体；
  - `assets_v3/layers_ck.py`：4× 超采样生成全部补齐维度（每项严格 16 变体，对齐 `web/loci.js`）；
  - `assets_v3/export_assets.py`：导出 **26 个图层目录 × 16 = 416 张 512×512 WebP** 到 `web/art5/`，生成 `web/art5/manifest.json`；
  - `web/art5/cat.js`：通过 sRGB `<feColorMatrix>` 动态着色，支持 22 项基因联动（含 16 色副色花纹对比度保护、16 眼型 × 16 瞳色含异瞳/星辉、16 体型微比例、16 耳/尾/毛量自动随主毛色着色）；
  - `web/art5/index.html`：浏览器巡检总览页（`/art5/index.html`）。

```bash
python assets_v3/export_assets.py   # 重建全部 416 张 WebP 图层与 manifest.json
python assets_v3/preview_web.py     # 生成离线视觉质检对照表（assets_v3/qa_v2/）
```

---

## 美术资产 v6.5（当前默认渲染器：`web/art5/`）

主界面（`web/game.js`）现默认采用 `web/art5/cat.js`（v6.5 独立图层渲染器）：

- **真正可控的分层叠色**：16 色底版躯干（`coat/00..15.webp`）+ `fur_mask.webp` 轮廓内裁切，将胸毛、花纹、贴爪袜饰精准限制在深色描边内，且五官（腮红 / 眼 / 眉 / 嘴）渲染在花纹之上，避免压眼。
- **独立配饰与防穿模叠戴**：头饰、颈饰、角、翼、光环各自独立 16 变体（含无），通过 `parts_acc.js` 的 `renderHeadAccessories()` 对帽子、角、光环做自动错层与高度抬升，支持叠戴不穿模。
- **三代家谱与显/隐性基因检索**：小猫手账支持三代交互家谱树（祖父母 → 父母 → 主角）与基因血脉来源标注；猫舍、繁育选猫（「找同隐性搭档」）与集市橱窗均支持按性状与仅隐性基因检索。
