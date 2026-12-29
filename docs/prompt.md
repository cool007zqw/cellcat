# CellCat 美术提示词

给图像模型用的提示词。目标不是"画一只猫"，而是**建立一个可复用的图层资产库**：
32 个部件 × 16 个变体，同一姿势、同一光照、同一描边粗细。

---

## 0. 先出风格锚点（只出一张，别批量）

先跑这张，确认风格对了再往下走。后面所有图都必须带上它作为风格参考。

```
a cute chibi cat character, sticker-style flat vector illustration,
sitting upright and facing the viewer, head slightly larger than body,
soft thick rounded outline in dark plum (#3a2530), 4px uniform width,
pastel gradient fur (cream to warm beige), big glossy eyes with two
sparkle highlights, tiny pink triangle nose, soft pink blush on cheeks,
small pointed ears, fluffy chest, two round front paws,
soft radial pastel background (pale mint), subtle drop shadow under the cat,
kawaii mobile game asset, flat shading, clean vector edges,
centered composition, square 1:1, no text, no watermark
```

**Negative**
```
text, watermark, signature, photorealistic fur, 3d render, harsh shadows,
outlines of varying thickness, extra limbs, human hands, realistic anatomy,
cluttered background, gradient mesh noise
```

---

## 1. 部件设定表（每个部件跑一张）

把 `{PART}` 换成下表里的部件名，一次出 16 个变体。

```
character sheet, 16 variations of {PART} for the same cute chibi cat,
arranged in a clean 4x4 grid on a plain light gray background,
identical face, identical fur color, identical lighting and outline weight,
each variation clearly different in shape, sticker-style flat vector,
thick soft dark-plum outline, pastel palette, no text, no labels
```

| {PART} | 变体方向 |
|---|---|
| ear shapes | pointy / folded / round / tall / tufted / curled / bunny / fox / short / calico / notched / large / tiny / white-tipped / horned |
| fur patterns | solid / tabby stripes / leopard spots / cow patch / tuxedo / cloud / sparkles / blotches / sock stripes / checker / flame / frost / gradient / rainbow |
| eye shapes | round / almond / sleepy / cat-slit / starry / crescent / huge / narrow / upturned / droopy / sparkle / derp / phoenix / misty |
| pupils | round / vertical slit / horizontal slit / star / cross / heart / crescent / dot / ring / hollow / glowing / double |
| headwear | none / bow / beret / crown / flower wreath / headphones / headband / top hat / witch hat / star clip / ahoge / pompom / cat-ear hat / halo crown / dragon crown |
| neckwear | none / bell collar / silk scarf / winter scarf / bow tie / necklace / bib / medal / chain / lace / fur collar / gem pendant |
| horns | none / small / unicorn / ram / antler / crystal / spiral / lightning / moon / star / branch / ice / fire / dragon |
| wings | none / feathered / butterfly / bat / light / ice / flame / star / mechanical / leaf / crystal / dragon / rainbow |
| halos | none / thin ring / double ring / starlight / flame / ice / gear / moon / rune / broken |
| tails | straight / curled / fluffy / bob / twin / lightning / ringed / pom / fish / question-mark / spiral |

---

## 2. 整只猫（做展示图 / 宣传图时用）

```
full-body chibi cat, sitting, {HEADWEAR}, {NECKWEAR}, {WINGS}, {PATTERN} fur,
{EYE COLOR} eyes, cute kawaii sticker style, soft thick plum outline,
pastel gradient shading, soft radial background, centered, square 1:1,
game collectible card art, no text
```

---

## 3. 一致性技巧

1. **锁定风格图**：Midjourney 用 `--sref <风格图URL> --sw 200`；SD 用 IP-Adapter / reference-only。
2. **锁定种子**：同一部件的 16 个变体用同一个 `--seed`，只改描述词，姿势才不会飘。
3. **固定构图**：所有图都写 `sitting, facing viewer, centered, 1:1`，否则没法做图层。
4. **描边必须统一**：AI 最容易在这里翻车（每张粗细不同）。要求 `uniform 4px outline`，
   出图后统一做一次描边后处理（或者在 prompt 里去掉描边，后期用 SVG filter 加）。
5. **背景分离**：要求 `plain light gray background`，方便抠图；不要透明底（多数模型处理不稳）。

---

## 4. 如果想直接用 AI 图当素材

现在的渲染器是**程序化 SVG**（32 字节 DNA → 图形），不需要任何图片。

换成 AI 图意味着改成**图层叠加**方案：32 个部件 × 16 张 PNG，每张 512×512、
同一画布对齐、透明底，运行时按 DNA 的 nibble 取图叠加。

这个改法我可以直接在 `web/render.js` 里做（保留 DNA/基因逻辑，只换渲染层），
但需要先拿到一整套对齐好的素材。
