// CellCat — 基因座定义（唯一数据源）
//
// DNA = 32 bytes，第 i 字节 = 第 i 个基因座。
//   高 4 位 = 显性等位基因（决定外观）
//   低 4 位 = 隐性等位基因（不显示，但会遗传）
// 每个基因座恰好 16 个等位基因（对应 nibble 0..15）。
//
// 权重 w[i] = 该等位基因的"常见度"，默认 10。
//   10+ = 普通, 5-9 = 少见, 2-4 = 稀有, 1 = 传说
//
// ⚠ 改动本表会改变稀有度经济，必须同步 crates/gene/src/loci.rs（权重），
//   否则 node scripts/gen-vectors.mjs 生成的血统校验和会对不上。

import { isEn } from './i18n.js';

/** @typedef {{ k: string, zh: string, en: string, kind: string, v: string[], vEn: string[], w: number[] }} Locus */

const D = 10; // 默认权重
const W = (arr) => arr;

/** @type {Locus[]} */
export const LOCI = [
  { k: 'body', zh: '体型', en: 'Body', kind: 'shape',
    v: ['幼圆', '修长', '壮硕', '团子', '梨形', '流线', '短腿', '高挑', '圆滚', '灵巧', '蓬松', '肥美', '精瘦', '弯月', '水滴', '方块'],
    vEn: ['Chubby Kit', 'Slender', 'Sturdy', 'Dumpling', 'Pear', 'Streamline', 'Munchkin', 'Tall', 'Round', 'Nimble', 'Fluffy', 'Plump', 'Lean', 'Crescent', 'Teardrop', 'Cube'],
    w: W([13, 12, 10, 11, 8, 8, 6, 7, 12, 11, 11, 10, 10, 3, 4, 3]) },
  { k: 'coat', zh: '毛色', en: 'Coat', kind: 'color',
    v: ['奶油', '橘虎', '玄猫', '银灰', '锡兰', '巧克力', '蓝灰', '薰衣草', '薄荷', '樱粉', '珊瑚', '金', '青碧', '雪白', '午夜', '焦糖'],
    vEn: ['Cream', 'Ginger', 'Obsidian', 'Silver', 'Cinnamon', 'Chocolate', 'Blue Gray', 'Lavender', 'Mint', 'Sakura', 'Coral', 'Gold', 'Jade', 'Snow', 'Midnight', 'Caramel'],
    w: W([12, 15, 13, 11, 7, 8, 9, 4, 4, 3, 4, 2, 3, 13, 1, 10]) },
  { k: 'pattern', zh: '花纹', en: 'Pattern', kind: 'pattern',
    v: ['无', '虎斑', '豹点', '奶牛', '燕尾', '云纹', '星点', '斑块', '条纹袜', '心形', '水波', '棋盘', '火焰', '霜纹', '渐变', '彩虹'],
    vEn: ['Solid', 'Tabby', 'Spotted', 'Tuxedo', 'Swallowtail', 'Clouded', 'Starry', 'Patched', 'Striped Socks', 'Hearts', 'Ripples', 'Checkered', 'Flame', 'Frost', 'Ombre', 'Rainbow'],
    w: W([15, 14, 7, 12, 8, 6, 3, 11, 10, 5, 5, 4, 2, 3, 2, 1]) },
  { k: 'belly', zh: '腹色', en: 'Belly', kind: 'color',
    v: ['白', '奶油', '浅灰', '杏', '米黄', '薄荷', '粉', '天蓝', '柠檬', '蜜桃', '紫', '橄榄', '炭', '银', '雾', '深棕'],
    vEn: ['White', 'Cream', 'Light Gray', 'Apricot', 'Beige', 'Mint', 'Pink', 'Sky Blue', 'Lemon', 'Peach', 'Violet', 'Olive', 'Charcoal', 'Silver', 'Mist', 'Espresso'],
    w: W([15, 13, 12, 11, 12, 4, 6, 4, 5, 7, 3, 6, 10, 8, 8, 11]) },
  { k: 'eyes', zh: '瞳色', en: 'Eye Color', kind: 'color',
    v: ['琥珀', '翠绿', '钴蓝', '紫罗兰', '金', '石榴红', '青', '银灰', '蜜糖', '苔绿', '玫瑰', '冰蓝', '橙', '墨黑', '异瞳', '星辉'],
    vEn: ['Amber', 'Emerald', 'Cobalt', 'Violet', 'Gold', 'Garnet', 'Cyan', 'Silver', 'Honey', 'Moss', 'Rose', 'Ice Blue', 'Orange', 'Ink', 'Heterochromia', 'Starlight'],
    w: W([14, 12, 7, 3, 8, 2, 6, 7, 13, 12, 3, 5, 13, 10, 1, 1]) },
  { k: 'eyeShape', zh: '眼型', en: 'Eye Shape', kind: 'shape',
    v: ['圆杏', '柳叶', '睡眼', '猫瞳', '星星', '月牙', '大眼', '细长', '上挑', '下垂', '闪烁', '呆萌', '丹凤', '雾眼', '双瞳', '瞳术'],
    vEn: ['Almond', 'Willow', 'Sleepy', 'Feline', 'Starry', 'Crescent', 'Doe-eyed', 'Slanted', 'Upturned', 'Droopy', 'Sparkling', 'Derpy', 'Phoenix', 'Misty', 'Double-Iris', 'Mystic'],
    w: W([14, 9, 11, 14, 3, 6, 13, 11, 10, 10, 7, 12, 6, 5, 2, 1]) },
  { k: 'ears', zh: '耳型', en: 'Ears', kind: 'shape',
    v: ['尖立', '折耳', '圆耳', '长耳', '绒毛', '双折', '兔耳', '狐耳', '短耳', '三花耳', '裂耳', '卷耳', '大耳', '小耳', '雪耳', '独角耳'],
    vEn: ['Pointed', 'Folded', 'Round', 'Long', 'Tufted', 'Double-Fold', 'Bunny', 'Fox', 'Short', 'Calico', 'Notched', 'Curl', 'Big', 'Tiny', 'Snowy', 'Unicorn'],
    w: W([15, 7, 9, 10, 8, 5, 3, 3, 12, 9, 7, 6, 11, 11, 4, 1]) },
  { k: 'tail', zh: '尾型', en: 'Tail', kind: 'shape',
    v: ['长直', '卷曲', '蓬松', '短尾', '无尾', '双尾', '闪电', '环纹', '绒球', '鱼尾', '问号', '螺旋', '拖地', '翘起', '折尾', '九尾'],
    vEn: ['Long', 'Curled', 'Fluffy', 'Bobtail', 'Tailless', 'Twin-Tail', 'Lightning', 'Ringed', 'Pom-Pom', 'Mermaid', 'Question', 'Spiral', 'Sweeping', 'Perky', 'Kinked', 'Nine-Tail'],
    w: W([15, 11, 12, 10, 6, 2, 3, 12, 7, 3, 11, 6, 13, 14, 9, 1]) },
  { k: 'chest', zh: '胸毛', en: 'Chest Fur', kind: 'shape',
    v: ['无', '小片', '大片', '心形', '菱形', '狮鬃', '围脖', '星形', '月牙', '波浪', '斑点', '条纹', '云朵', '羽毛', '几何', '极光'],
    vEn: ['None', 'Small Patch', 'Bib', 'Heart', 'Diamond', 'Lion Mane', 'Scarf', 'Star', 'Crescent', 'Wave', 'Spotted', 'Striped', 'Cloud', 'Feather', 'Geometric', 'Aurora'],
    w: W([15, 13, 12, 5, 7, 6, 9, 3, 3, 8, 11, 11, 7, 4, 4, 1]) },
  { k: 'mouth', zh: '嘴型', en: 'Mouth', kind: 'shape',
    v: ['微笑', '张嘴', '吐舌', '撇嘴', '猫嘴', '三角', '圆嘴', '露齿', '嘟嘴', '歪嘴', '无声喵', '大笑', '抿嘴', '虎牙', '波浪', '心形'],
    vEn: ['Smile', 'Open', 'Blep', 'Pout', 'Kitty ":3"', 'Triangle', 'Round', 'Toothy', 'Puff', 'Smirk', 'Silent Meow', 'Laugh', 'Shy', 'Fang', 'Wavy', 'Heart'],
    w: W([14, 12, 8, 11, 15, 12, 11, 10, 10, 10, 8, 10, 13, 6, 7, 4]) },
  { k: 'whiskers', zh: '胡须', en: 'Whiskers', kind: 'shape',
    v: ['三根', '五根', '长须', '短须', '卷须', '无', '上扬', '下垂', '粗须', '细须', '闪须', '双色须', '星须', '风须', '断须', '玉须'],
    vEn: ['3-Strand', '5-Strand', 'Long', 'Short', 'Curly', 'None', 'Perky', 'Droopy', 'Thick', 'Fine', 'Sparkle', 'Two-Tone', 'Starry', 'Breezy', 'Snipped', 'Jade'],
    w: W([15, 13, 13, 12, 7, 7, 11, 11, 11, 12, 3, 6, 3, 4, 10, 2]) },
  { k: 'nose', zh: '鼻型', en: 'Nose', kind: 'shape',
    v: ['三角', '心形', '圆形', '粉色', '黑色', '小点', '倒三角', '方块', '菱形', '星形', '蝶形', '半月', '水滴', '连鼻', '珠鼻', '玉鼻'],
    vEn: ['Triangle', 'Heart', 'Button', 'Pink', 'Black', 'Dot', 'Inv-Triangle', 'Square', 'Diamond', 'Star', 'Butterfly', 'Half-Moon', 'Drop', 'Bridge', 'Pearl', 'Jade'],
    w: W([15, 8, 12, 14, 14, 13, 14, 6, 7, 4, 5, 6, 8, 10, 3, 2]) },
  { k: 'fur', zh: '毛量', en: 'Fur Texture', kind: 'shape',
    v: ['短毛', '中长', '长毛', '超长', '绒毛', '微卷', '爆炸', '顺滑', '蓬松', '贴服', '丝绸', '羊毛', '亮泽', '稀疏', '厚重', '云朵'],
    vEn: ['Shorthair', 'Medium', 'Longhair', 'Extra Long', 'Velvet', 'Wavy', 'Poofy', 'Sleek', 'Fluffy', 'Smooth', 'Silky', 'Woolly', 'Glossy', 'Wispy', 'Plush', 'Cloudy'],
    w: W([15, 13, 10, 8, 11, 7, 7, 13, 11, 12, 5, 6, 9, 10, 10, 4]) },
  { k: 'brow', zh: '眉', en: 'Brows', kind: 'shape',
    v: ['无', '细挑', '粗厚', '下垂', '上挑', '八字', '一字', '点眉', '云眉', '断眉', '白眉', '长眉', '短眉', '弯眉', '怒眉', '喜眉'],
    vEn: ['None', 'Thin Arch', 'Thick', 'Worried', 'Raised', 'Puppy', 'Straight', 'Dot', 'Cloud', 'Notched', 'White', 'Long', 'Short', 'Curved', 'Fierce', 'Happy'],
    w: W([16, 12, 11, 11, 11, 9, 11, 8, 5, 7, 6, 11, 12, 12, 10, 10]) },
  { k: 'blush', zh: '腮红', en: 'Blush', kind: 'color',
    v: ['无', '淡粉', '蜜桃', '珊瑚', '紫晕', '星点', '斜纹', '圆点', '心形', '三道', '渐层', '闪粉', '橙晕', '蓝晕', '绿晕', '金晕'],
    vEn: ['None', 'Soft Pink', 'Peach', 'Coral', 'Lavender', 'Starry', 'Slash', 'Polka', 'Heart', '3-Stripe', 'Gradient', 'Glitter', 'Apricot', 'Sky', 'Mint', 'Gold'],
    w: W([16, 13, 12, 11, 6, 5, 11, 11, 6, 9, 8, 4, 10, 5, 5, 3]) },
  { k: 'headwear', zh: '头饰', en: 'Headwear', kind: 'accessory',
    v: ['无', '蝴蝶结', '贝雷帽', '王冠', '花环', '耳机', '发带', '小礼帽', '巫师帽', '花夹', '呆毛', '星星夹', '绒球', '猫耳帽', '光环冠', '龙冠'],
    vEn: ['None', 'Ribbon Bow', 'Beret', 'Crown', 'Flower Wreath', 'Headphones', 'Headband', 'Top Hat', 'Wizard Hat', 'Flower Clip', 'Ahoge', 'Star Clip', 'Pom-Pom', 'Kitty Hood', 'Halo Crown', 'Dragon Crown'],
    w: W([16, 10, 7, 2, 8, 6, 11, 6, 4, 10, 12, 8, 9, 7, 2, 1]) },
  { k: 'neck', zh: '颈饰', en: 'Neckwear', kind: 'accessory',
    v: ['无', '铃铛项圈', '丝巾', '围巾', '领结', '项链', '围兜', '勋章', '锁链', '蕾丝', '毛领', '宝石坠', '皮革', '麻绳', '玉环', '星链'],
    vEn: ['None', 'Bell Collar', 'Silk Scarf', 'Knit Scarf', 'Bowtie', 'Necklace', 'Bib', 'Medal', 'Chain', 'Lace', 'Fur Collar', 'Gem Pendant', 'Leather', 'Hemp Cord', 'Jade Ring', 'Star Chain'],
    w: W([16, 13, 9, 10, 10, 6, 11, 5, 6, 8, 7, 3, 11, 12, 2, 1]) },
  { k: 'horns', zh: '角', en: 'Horns', kind: 'accessory',
    v: ['无', '小角', '独角', '羊角', '鹿角', '水晶角', '螺旋角', '闪电角', '月角', '星角', '树枝角', '冰角', '火角', '龙角', '王角', '虚空角'],
    vEn: ['None', 'Nubs', 'Unicorn', 'Ram', 'Antlers', 'Crystal', 'Spiral', 'Lightning', 'Moon', 'Star', 'Branch', 'Ice', 'Flame', 'Dragon', 'Royal', 'Void'],
    w: W([16, 8, 2, 6, 5, 3, 4, 4, 3, 2, 6, 3, 3, 1, 1, 1]) },
  { k: 'wings', zh: '翼', en: 'Wings', kind: 'accessory',
    v: ['无', '小翅', '蝶翅', '羽翼', '蝠翼', '光翼', '冰翼', '焰翼', '星翼', '机械翼', '叶翼', '水晶翼', '龙翼', '影翼', '彩虹翼', '虚空翼'],
    vEn: ['None', 'Tiny', 'Butterfly', 'Angel', 'Bat', 'Light', 'Ice', 'Flame', 'Star', 'Mecha', 'Leaf', 'Crystal', 'Dragon', 'Shadow', 'Rainbow', 'Void'],
    w: W([16, 8, 5, 4, 5, 2, 3, 3, 2, 4, 6, 3, 1, 2, 1, 1]) },
  { k: 'halo', zh: '光环', en: 'Halo', kind: 'accessory',
    v: ['无', '细环', '双环', '星光环', '火焰环', '冰环', '齿轮环', '月环', '十字环', '破碎环', '翠光环', '彩虹环', '蜂巢环', '符文环', '日环', '虚空环'],
    vEn: ['None', 'Thin Ring', 'Double Ring', 'Starlight', 'Flame', 'Ice', 'Gear', 'Moon', 'Cross', 'Shattered', 'Emerald', 'Rainbow', 'Honeycomb', 'Rune', 'Solar', 'Void'],
    w: W([16, 8, 6, 3, 3, 3, 5, 3, 4, 4, 5, 2, 6, 2, 1, 1]) },
  { k: 'bg', zh: '背景', en: 'Backdrop', kind: 'color',
    v: ['晴空', '樱花', '夜空', '薄荷', '奶油', '暮色', '雪原', '森林', '海雾', '糖果', '极光', '沙丘', '霓虹', '纸鸢', '星辰', '空白'],
    vEn: ['Clear Sky', 'Sakura', 'Night Sky', 'Mint', 'Cream', 'Twilight', 'Snowfield', 'Forest', 'Sea Mist', 'Candy', 'Aurora', 'Dunes', 'Neon', 'Kite', 'Starry', 'Blank'],
    w: W([13, 6, 9, 12, 14, 11, 7, 11, 9, 7, 1, 10, 4, 8, 2, 16]) },
  { k: 'sparkle', zh: '星点', en: 'Sparkles', kind: 'shape',
    v: ['无', '微量', '少量', '中量', '大量', '星形', '菱形', '圆点', '十字', '雪花', '爱心', '泡泡', '萤火', '光尘', '流星', '银河'],
    vEn: ['None', 'Trace', 'Light', 'Medium', 'Heavy', 'Stars', 'Diamonds', 'Dots', 'Crosses', 'Snowflakes', 'Hearts', 'Bubbles', 'Fireflies', 'Stardust', 'Meteors', 'Galaxy'],
    w: W([16, 13, 12, 10, 8, 6, 8, 11, 7, 6, 7, 9, 5, 5, 2, 1]) },
  { k: 'marking', zh: '印记', en: 'Markings', kind: 'shape',
    v: ['无', '额心', '眼角', '脸颊', '耳后', '爪心', '尾尖', '背部', '腰侧', '胸口', '眉间', '鼻梁', '三花', '虎纹', '星印', '月印'],
    vEn: ['None', 'Forehead', 'Eye Corner', 'Cheek', 'Behind Ear', 'Paw Pad', 'Tail Tip', 'Back', 'Flank', 'Chest', 'Brow', 'Nose Bridge', 'Calico', 'Tiger', 'Star Mark', 'Moon Mark'],
    w: W([16, 7, 8, 10, 10, 9, 11, 12, 11, 11, 6, 10, 12, 13, 2, 2]) },
  { k: 'pupil', zh: '瞳孔', en: 'Pupil', kind: 'shape',
    v: ['圆', '竖瞳', '横瞳', '星瞳', '十字', '心形', '月牙', '点瞳', '环瞳', '空洞', '发光', '双瞳', '漩涡', '雪花', '火焰', '黑洞'],
    vEn: ['Round', 'Slit', 'Goat', 'Star', 'Cross', 'Heart', 'Crescent', 'Pinpoint', 'Ring', 'Hollow', 'Glowing', 'Double', 'Spiral', 'Snowflake', 'Flame', 'Black Hole'],
    w: W([14, 15, 8, 3, 4, 4, 4, 11, 7, 6, 5, 2, 3, 3, 2, 1]) },
  { k: 'tongue', zh: '舌头', en: 'Tongue', kind: 'shape',
    v: ['无', '微露', '小舌', '长舌', '心形', '分叉', '蓝舌', '粉舌', '发光', '卷舌', '双舌', '刺舌', '绒舌', '玉舌', '泪舌', '无二'],
    vEn: ['None', 'Peek', 'Tiny', 'Long', 'Heart', 'Forked', 'Blue', 'Pink', 'Glowing', 'Curled', 'Twin', 'Spiky', 'Fuzzy', 'Jade', 'Dewdrop', 'Unique'],
    w: W([16, 13, 12, 10, 6, 5, 5, 14, 3, 8, 3, 12, 10, 2, 4, 2]) },
  { k: 'fangs', zh: '獠牙', en: 'Fangs', kind: 'shape',
    v: ['无', '单颗', '双颗', '虎牙', '獠牙', '吸血鬼', '象牙', '闪牙', '缺牙', '金牙', '玉牙', '冰牙', '火牙', '龙牙', '隐牙', '无二'],
    vEn: ['None', 'Single', 'Twin', 'Canines', 'Tusks', 'Vampire', 'Ivory', 'Sparkle', 'Gap', 'Gold', 'Jade', 'Ice', 'Flame', 'Dragon', 'Hidden', 'Unique'],
    w: W([16, 12, 11, 10, 8, 6, 6, 5, 11, 3, 3, 3, 3, 1, 13, 2]) },
  { k: 'socks', zh: '袜色', en: 'Socks', kind: 'shape',
    v: ['无', '前双', '后双', '四足', '白袜', '黑袜', '渐变', '条纹', '斑点', '蕾丝', '毛边', '长袜', '短袜', '不对称', '星星', '彩虹'],
    vEn: ['None', 'Front Paws', 'Back Paws', 'All Four', 'White', 'Black', 'Ombre', 'Striped', 'Spotted', 'Lace', 'Fluffy Cuff', 'Stockings', 'Ankle', 'Mismatched', 'Starry', 'Rainbow'],
    w: W([16, 13, 12, 11, 14, 11, 6, 8, 10, 5, 8, 9, 12, 10, 3, 2]) },
  { k: 'tailTip', zh: '尾尖', en: 'Tail Tip', kind: 'shape',
    v: ['同色', '白色', '黑色', '渐层', '星星', '心形', '火苗', '冰晶', '光环', '花瓣', '丝带', '铃铛', '流苏', '宝石', '彩虹', '闪光'],
    vEn: ['Matching', 'White', 'Black', 'Ombre', 'Star', 'Heart', 'Flame', 'Ice Crystal', 'Halo', 'Petal', 'Ribbon', 'Bell', 'Tassel', 'Gem', 'Rainbow', 'Sparkle'],
    w: W([16, 13, 13, 10, 4, 6, 3, 3, 3, 6, 8, 8, 7, 2, 2, 5]) },
  { k: 'eyelash', zh: '睫毛', en: 'Eyelashes', kind: 'shape',
    v: ['无', '短', '长', '卷翘', '浓密', '稀疏', '金', '黑', '白', '彩色', '星形', '下垂', '上扬', '双层', '闪烁', '泪滴'],
    vEn: ['None', 'Short', 'Long', 'Curled', 'Lush', 'Wispy', 'Gold', 'Black', 'White', 'Pastel', 'Starry', 'Droopy', 'Lifted', 'Double', 'Sparkle', 'Dewy'],
    w: W([16, 14, 11, 10, 10, 13, 6, 13, 8, 4, 3, 11, 11, 7, 5, 5]) },
  { k: 'temper', zh: '性情', en: 'Temperament', kind: 'text',
    v: ['温顺', '好奇', '傲娇', '慵懒', '活泼', '高冷', '黏人', '贪吃', '胆小', '勇敢', '狡黠', '呆萌', '优雅', '暴躁', '神秘', '佛系'],
    vEn: ['Gentle', 'Curious', 'Tsundere', 'Lazy', 'Playful', 'Aloof', 'Clingy', 'Foodie', 'Shy', 'Brave', 'Clever', 'Derpy', 'Graceful', 'Feisty', 'Mysterious', 'Zen'],
    w: W([11, 13, 13, 14, 12, 11, 10, 14, 12, 7, 8, 10, 7, 10, 5, 6]) },
  { k: 'voice', zh: '叫声', en: 'Meow', kind: 'text',
    v: ['喵', '软喵', '奶音', '低吼', '呼噜', '啾', '喵呜', '嗷', '哼唧', '尖喵', '沙哑', '悦耳', '颤音', '长喵', '短促', '无声'],
    vEn: ['Meow', 'Soft Mew', 'Squeak', 'Growl', 'Purr', 'Chirp', 'Mewl', 'Yowl', 'Whimper', 'High Mew', 'Raspy', 'Melodic', 'Trill', 'Long Meow', 'Short Bip', 'Silent'],
    w: W([15, 12, 10, 11, 14, 7, 13, 11, 11, 10, 9, 6, 7, 12, 12, 5]) },
  { k: 'aura', zh: '气场', en: 'Aura', kind: 'color',
    v: ['无', '暖阳', '霜蓝', '金光', '火焰', '冰雾', '钢灰', '幻紫', '晨曦', '墨影', '翠意', '樱色', '琥珀', '翡翠', '炽白', '虚空'],
    vEn: ['None', 'Warm Sun', 'Frost Blue', 'Golden', 'Flame', 'Ice Mist', 'Steel', 'Mystic Purple', 'Dawn', 'Ink Shadow', 'Jade', 'Sakura', 'Amber', 'Emerald', 'Radiant', 'Void'],
    w: W([16, 8, 6, 2, 3, 4, 8, 3, 7, 3, 6, 6, 5, 2, 2, 1]) },
];

export const locusLabel = (l) => (isEn() ? (l?.en || l?.zh || '') : (l?.zh || ''));
export const alleleLabel = (l, idx) => (isEn() ? (l?.vEn?.[idx] ?? l?.v?.[idx] ?? '') : (l?.v?.[idx] ?? ''));
export const tierLabel = (t) => (isEn() ? ({ common: 'Common', uncommon: 'Uncommon', rare: 'Rare', legend: 'Legend' }[t?.en] || t?.en || '') : (t?.zh || ''));

/** 稀有度分级 */
export function tierOf(weight) {
  if (weight >= 10) return { zh: '普通', en: 'common', cls: 't-common' };
  if (weight >= 5) return { zh: '少见', en: 'uncommon', cls: 't-uncommon' };
  if (weight >= 2) return { zh: '稀有', en: 'rare', cls: 't-rare' };
  return { zh: '传说', en: 'legend', cls: 't-legend' };
}

/** 规范化权重（缺省 10） */
export function weightOf(locus, idx) {
  const w = locus.w && locus.w[idx];
  return typeof w === 'number' ? w : D;
}

/** 基因座权重的 FNV-1a 校验和，用于和 Rust 侧对表 */
export function lociChecksum() {
  let h = 0x811c9dc5;
  const feed = (s) => {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  for (const l of LOCI) {
    feed(l.k + ':');
    for (let i = 0; i < 16; i++) feed(String(weightOf(l, i)) + ',');
    feed(';');
  }
  return '0x' + h.toString(16).padStart(8, '0');
}
