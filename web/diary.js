// 暖暖猫舍 — 高多样性小猫手账日记引擎
// 融合：16 种性格独立语风 × 4 种互动反馈 × 6 个时段与季节 × 32 位基因特征 × 室友/下午茶/亲密度生态 × 6 种手账体裁 × 历史防重

import { LOCI, alleleLabel } from './loci.js';
import { geneMap } from './gene.js';
import { isEn } from './i18n.js';
import {
  TEMPER_DIARY_EN, ACTION_LINES_EN, TIME_SLOTS_EN,
  seasonHintEn, collectTraitSnippetsEn, roommateSnippetEn, bondOrFeastSnippetEn,
} from './diary-en.js';

const MAX_DIARY_LEN = 116;
const MAX_DIARY_LEN_EN = 220;

/* ------------------------------- 确定性混合随机（FNV-1a + xorshift32） ------------------------------- */

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function makeRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function pick(arr, rng) {
  if (!arr || !arr.length) return '';
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

function dnaHexCompact(dna) {
  if (!dna) return '00';
  let out = '';
  for (let i = 0; i < dna.length; i++) {
    out += (dna[i] & 0xff).toString(16).padStart(2, '0');
  }
  return out;
}

/* ------------------------------- 语风分组与 16 性格专属语库 ------------------------------- */
// 0温顺 1好奇 2傲娇 3慵懒 4活泼 5高冷 6黏人 7贪吃 8胆小 9勇敢 10狡黠 11呆萌 12优雅 13暴躁 14神秘 15佛系

const VOICE_GROUP = [
  'soft', 'play', 'tsun', 'zen', 'play', 'tsun', 'soft', 'play',
  'soft', 'play', 'tsun', 'zen', 'zen', 'tsun', 'zen', 'zen',
];

const TEMPER_DIARY = [
  // 0 温顺
  {
    moods: ['暖洋洋', '软绵绵', '很安心', '想贴贴', '心软软'],
    openings: [
      '轻轻把爪子揣进怀里，心里像晒过太阳的棉被一样暖。',
      '靠在窗边听见你的脚步声，尾巴不自觉地慢悠悠晃了起来。',
      '今天也是乖乖等你回家的好小猫，连呼吸都变得软乎乎的。',
      '窝在最松软的靠垫上，觉得有你在的猫舍就是全世界最暖的地方。',
    ],
    closings: [
      '只要你在身边，今天就没有一点点烦恼啦。',
      '希望你今晚也能像我一样，做个暖烘烘的好梦。',
      '明天我也会乖乖坐在老位置，等你伸手摸摸头。',
      '把今天攒下的温柔都折进小爪心，留着下次见面送给你。',
    ],
  },
  // 1 好奇
  {
    moods: ['雷达全开', '发现新大陆', '眼冒星星', '蠢蠢欲动', '满脑问号'],
    openings: [
      '蹲在窗台研究了好久飘过的浮尘，总觉得它们在排练什么秘密队形。',
      '竖起耳朵侦查了一圈猫舍的每个角落，今天也收集到三条新情报！',
      '刚刚盯着墙上的光斑看了十分钟，差点以为能把它按进爪子里。',
      '听见门外有一丁点动静就立刻探出脑袋，本探险家绝不错过任何热闹。',
    ],
    closings: [
      '下次你回来，记得给我讲讲外面世界的新鲜事呀！',
      '明天决定去探索柜子顶上的神秘领地，先写进手账记一笔。',
      '好奇心又满格了，感觉这间小屋每天都藏着新彩蛋。',
      '嘘，我好像又发现了一个闪闪发亮的小秘密，明天再告诉你。',
    ],
  },
  // 2 傲娇
  {
    moods: ['口嫌体正直', '勉强开心', '哼唧唧', '暗暗得意', '嘴硬心软'],
    openings: [
      '先说好，我趴在门口只是因为那里通风好，绝对不是在等你。',
      '哼，看在你今天表现还算及格的份上，勉为其难在手账里记你一笔。',
      '其实我本来想高冷一整天的，结果尾巴自己没出息地翘成了问号。',
      '别以为摸两下就能收买本猫——好吧，刚才那一下力道确实还行。',
    ],
    closings: [
      '才、才没有很期待明天再见到你呢，反正你准时来就是了。',
      '不许把今天的事告诉别的小猫，不然明天就不让你碰肚皮了！',
      '算了，看在你这么诚心的份上，明天也特别批准你来贴贴吧。',
      '本猫的偏爱可是限量版，你可要好好珍惜才行。',
    ],
  },
  // 3 慵懒
  {
    moods: ['电量 20%', '午睡冠军', '摊成猫饼', '慢半拍', '好困呀'],
    openings: [
      '今天最重要的日程是把阳光从东边晒到西边，目前进度非常理想。',
      '伸了个超长懒腰，差点把自己拉成一根会呼噜的面条。',
      '打了个慢半拍的哈欠，决定把今天的烦恼全部推迟到下辈子再想。',
      '找了块温度刚好的地板摊成猫饼，连动一下耳朵都觉得是大工程。',
    ],
    closings: [
      '你也要记得偶尔像我一样躺平发呆，别太累着自己呀。',
      '写完这一行眼睛又要眯起来了，剩下的话梦里再跟你说。',
      '呼噜……今天也是圆满完成“什么都不干”伟大目标的一天。',
      '如果能和你一起窝在毯子里听雨打盹，那一定是满分生活。',
    ],
  },
  // 4 活泼
  {
    moods: ['元气满格', '蹦蹦跳跳', '超兴奋', '能量爆棚', '乐开花'],
    openings: [
      '在猫舍跑酷了三大圈，顺便对着空气挥出了一套无敌猫猫拳！',
      '今天精力值直接拉满，感觉能一口气跳上最高的猫爬架！',
      '听见你来的那一刻，四只小爪子像装了弹簧一样哒哒冲向门口。',
      '从早到晚都像在过节一样开心，连空气里都飘着快乐的泡泡！',
    ],
    closings: [
      '明天还要继续玩个痛快，记得把电量充饱再来找我哦！',
      '耶！有你陪着的每一天都比昨天更好玩一百分！',
      '今晚打算在梦里也举办一场猫舍运动会，裁判席留给你！',
      '拍拍小胸脯宣布：今日份快乐指标超额完成♪',
    ],
  },
  // 5 高冷
  {
    moods: ['波澜不惊', '清冷贵气', '优雅营业', '矜持满意', '月下独行'],
    openings: [
      '端坐在窗台俯瞰整间小屋，维持着一贯从容优雅的体面。',
      '喧闹与我无关，我只负责在最安静的角落保持毛发一丝不苟。',
      '虽然嘴上什么都没说，但你路过时我的目光确实停留了三秒。',
      '今日风声轻柔，适合独自整理胡须，顺便验收你的照料成果。',
    ],
    closings: [
      '别误会，我只对你一个人卸下防备而已。',
      '今天的陪伴勉强打九十九分，扣一分怕你骄傲。',
      '夜深了，你安心忙自己的事，我在不远处静静陪着就好。',
      '能被本猫写进手账的人寥寥无几，你算是最特别的那位。',
    ],
  },
  // 6 黏人
  {
    moods: ['超级想你', '求抱抱', '贴贴上瘾', '小挂件', '心花怒放'],
    openings: [
      '才一会儿没看见你，我就已经在心里数了十七遍你的名字。',
      '恨不得变成一枚毛茸茸的挂件，一天二十四小时挂在你袖口上。',
      '只要你一坐下，我就想立刻滑进你怀里把自己盘成一个小甜团。',
      '偷偷闻了闻你留下的气息，觉得心里像灌了蜜糖一样甜丝丝的。',
    ],
    closings: [
      '不管去哪儿都要记得早点回来看我呀，我会一直贴着门等你的♡',
      '最最最喜欢你了，今天也是百分之百被你偏爱的小幸福！',
      '手借我当一会儿小枕头好不好？明天也要继续贴贴不许耍赖。',
      '在手账角落画了三颗歪歪扭扭的小爱心，全部盖章送给你。',
    ],
  },
  // 7 贪吃
  {
    moods: ['馋嘴上线', '肚皮圆滚', '想吃加餐', '干饭魂燃', '回味无穷'],
    openings: [
      '刚听见塑料袋轻响了一下，我零点一秒就瞬移到了食碗旁边。',
      '认真盘点了一下今日菜单，觉得人生最大的意义果然是吃饱喝足。',
      '趴在食盆旁咽了咽口水，脑海里已经循环播放了十遍冻干雨的画面。',
      '摸了摸软软的小肚皮，觉得它还差一口香喷喷的加餐才能达到完美弧度。',
    ],
    closings: [
      '只要碗里有粮、手心有你，本猫就是世界上最富有的吃货！',
      '明天如果能加个草莓味小罐头，我就把呼噜声开到最大档。',
      '吃饱了才有力气更喜欢你呀，这可是颠扑不破的猫界真理！',
      '写完日记准备去梦里逛零食夜市，顺便也给你留一根小鱼干。',
    ],
  },
  // 8 胆小
  {
    moods: ['悄悄探头', '被治愈了', '小小安心', '害羞脸红', '鼓起勇气'],
    openings: [
      '外面突然响了一声，我先躲进了抱枕后面，听见是你才悄悄探出耳朵。',
      '虽然平时有点容易紧张，但只要闻到你熟悉的气息，心跳就会慢慢安稳下来。',
      '小心翼翼伸出一只爪尖碰了碰阳光，发现今天的世界其实很温柔。',
      '缩在最喜欢的角落里偷偷观察你，觉得你笑起来的样子最有安全感。',
    ],
    closings: [
      '谢谢你总是放轻动作照顾我，有你在我就没那么害怕啦。',
      '今天又比昨天勇敢了一点点，因为知道回头就能看见你。',
      '可以让我再躲进你怀里充一会儿电吗？哪怕一小会儿也好♡',
      '把今天被温柔对待的感觉小心收好，留着对抗明天的小紧张。',
    ],
  },
  // 9 勇敢
  {
    moods: ['巡逻完毕', '小小骑士', '胸脯挺挺', '气势十足', '守护成功'],
    openings: [
      '今天绕着猫舍认真巡逻了两圈，确认没有任何坏情绪敢靠近这里！',
      '挺起毛茸茸的小胸脯站在窗台放哨，本守护神今日依然全勤在岗。',
      '哪怕窗外风吹树叶哗啦响，我也稳稳守在门口没有退后半步！',
      '虽然个头小小一只，但保护你和这间暖暖小屋的决心比山还大。',
    ],
    closings: [
      '放心去忙你的事吧，猫舍的和平由我来守护，坏心情统统打跑！',
      '击个猫爪约定好啦：明天你也要像我一样元气满满、无所畏惧！',
      '今天的巡逻日志记为“全境安全”，奖励自己一个骄傲的甩尾。',
      '只要有我在，就没有什么小困难能欺负到我的主人！',
    ],
  },
  // 10 狡黠
  {
    moods: ['小计得逞', '机灵鬼', '偷偷窃喜', '拿捏住了', '歪头杀'],
    openings: [
      '刚刚试着歪头眨了眨眼，果然又精准拿捏住了你最心软的角度。',
      '嘻嘻，我把最喜欢的小玩具藏在了秘密基地，连影子都没发现。',
      '表面上在乖乖舔爪子，其实余光一直在盘算怎么多骗你一次摸摸。',
      '本机灵鬼早就摸清了你的规律：只要蹭蹭手腕，好事就会立刻发生。',
    ],
    closings: [
      '被你看穿小心思也没关系，反正你还是会宠我的，对吧♪',
      '明天打算研发新招式“翻肚皮二连击”，你就等着投降吧。',
      '悄悄记一笔：今日撒娇投入产出比极高，值得继续保持！',
      '嘘，别声张，其实我最喜欢看你拿我没办法又笑着宠我的样子。',
    ],
  },
  // 11 呆萌
  {
    moods: ['大脑加载中', '天然迷糊', '愣愣可爱', '诶嘿嘿', '慢半拍'],
    openings: [
      '刚才踩奶踩得太投入，一不小心踩到了自己的尾巴，愣了三秒才反应过来。',
      '盯着镜子里那只可爱小猫看了好久，才想起来那好像就是我自己！',
      '大脑偶尔会响起加载中的小圆圈，但喜欢你这件事从来不需要思考。',
      '追着自己的尾巴转了两圈，忘了原本要干嘛，干脆原地坐下卖个萌。',
    ],
    closings: [
      '诶嘿，虽然常常慢半拍，但贴贴的时候我是全宇宙最认真的！',
      '刚刚本来想写一句很厉害的感悟，一打哈欠全忘了，总之今天好开心！',
      '脑袋空空也挺好的，这样就能装下满满一屋子关于你的快乐啦。',
      '如果我呆呆看着你半天没动，那一定是在悄悄喜欢你哦。',
    ],
  },
  // 12 优雅
  {
    moods: ['从容惬意', '仪态满分', '午茶心境', '温润如茶', '精致时光'],
    openings: [
      '前爪并拢端坐在阳光落下的方寸之地，连影子都透着几分从容。',
      '细细梳理过每一缕毛发，今天也要像绘本里的名媛一样优雅度日。',
      '听着屋里轻缓的节奏，觉得此刻的时光就像一杯温度恰好的红茶。',
      '微微扬起下巴感受微风拂过耳尖，生活里的仪式感就藏在这些瞬间。',
    ],
    closings: [
      '愿你的今日也如暖茶与花香般舒展，事事皆能从容以待。',
      '与你共度的每一刻都格外精致，值得用最工整的字迹记在手账里。',
      '轻轻碰一下你的指尖以示晚安，明天再一同赴一场温柔之约。',
      '真正的优雅，大概就是在你身边也能自在地呼噜出声吧。',
    ],
  },
  // 13 暴躁
  {
    moods: ['微微炸毛', '顺毛成功', '凶萌凶萌', '勉强消气', '辣椒转糯'],
    openings: [
      '原本因为窗外那只麻雀太吵差点炸毛，结果你一出现气势就泄了一半。',
      '哼！今天谁都不许惹我——不过既然是你来了，那就破例收起小爪子。',
      '刚才对着空气凶巴巴挥了两拳，宣泄完小脾气反而觉得神清气爽。',
      '别笑我容易炸毛，我只是把所有的热烈和在乎都写在了脸上！',
    ],
    closings: [
      '算你识相，把本猫的毛顺得这么服帖，今晚就暂且原谅全世界吧。',
      '喂，下次不许太久不来看我，不然我真的会气鼓鼓地背对着你！',
      '虽说脾气像小辣椒，但对你心软起来也就三秒钟的事。',
      '记好了：只有你能把炸毛的我三下摸成软乎乎的糯米糍。',
    ],
  },
  // 14 神秘
  {
    moods: ['星象吉兆', '月光密语', '灵感微闪', '占卜应验', '静谧奇遇'],
    openings: [
      '今天在窗台听见了风铃与尘埃的密语，它们说你很快就会遇见小确幸。',
      '凝视着光影在地板上缓缓移动，仿佛读懂了一页写给猫猫的星图。',
      '总觉得我们的相遇早就写在银河的某一格里，连重逢的时刻都刚刚好。',
      '刚刚闭上眼睛占卜了一下今日运势：宜吸猫、宜放空、宜被温柔善待。',
    ],
    closings: [
      '嘘，我把一颗小小的幸运星藏进了你口袋，明天记得查收✦',
      '把今天所有零碎的烦恼交给月光保管，你只管安心睡个好觉。',
      '指尖传来的温度带着淡淡的魔法波动，让这间小屋亮了起来。',
      '宇宙很大，但此刻你的掌心就是我最想降落的坐标。',
    ],
  },
  // 15 佛系
  {
    moods: ['心如止水', '随缘自在', '松弛满分', '禅意吸猫', '人间值得'],
    openings: [
      '窗外云卷云舒，屋里猫呼噜噜，今天也是不争不抢的松弛好日子。',
      '吸气、呼气、晒太阳，觉得天大的事都比不上此刻的安稳自在。',
      '看开啦，小鱼干会有的，好天气也会有的，慢一点也没关系。',
      '盘成一团打坐了半小时，悟出一条真理：与其内耗，不如多吸一口猫。',
    ],
    closings: [
      '莫慌莫急，一切都是最好的安排，累了就来我身边歇歇脚吧。',
      '随缘贴贴，随喜开心，愿你今天也能把节奏放得像猫步一样轻。',
      '人间值得，午后阳光值得，能陪在你身边的今天更值得。',
      '今日禅语：心宽一寸，猫饼就多一分松软。',
    ],
  },
];

/* ------------------------------- 互动动作 × 语风组反馈 ------------------------------- */

const ACTION_LINES = {
  pet: {
    soft: [
      '被你轻轻顺着头顶摸到耳后，喉咙里的呼噜开关一下子就打开了。',
      '你掌心的温度好暖呀，我忍不住把小脸往你手心里又蹭深了一点。',
      '被你温柔挠了挠下巴，舒服得眼睛眯成了两条弯弯的小月牙。',
      '你指尖落下来的时候轻得像羽毛，我差点幸福得原地踩起奶来。',
      '贴着你的手背蹭了好几下，想把我的味道也偷偷留一点在你身上。',
    ],
    play: [
      '被你揉了揉脑袋，我立刻得意地翘起尾巴在你脚边绕了半圈！',
      '你一伸手摸我，我就顺势翻了个小身把最软的肚皮亮出来邀功。',
      '享受了一套超解压的耳后按摩，感觉整只猫都满血复活啦！',
      '被你拍拍头表扬了，小胡须都跟着开心得微微往上翘。',
      '你挠下巴的技术越来越熟练了，本猫决定给你颁发金牌撸猫证书！',
    ],
    tsun: [
      '被你顺毛摸了三下，虽然嘴上哼了一声，但耳朵已经诚实地软了下来。',
      '你手心的温度还算合格，我就勉强允许你多揉一会儿下巴吧。',
      '本想躲开你的手，结果力度刚刚好，只好装作若无其事地继续享受。',
      '别以为挠到我最舒服的地方就能得意，不过……明天可以再按这个力度来。',
      '被你摸得差点破功呼噜出声，赶紧清了清嗓子维持住高冷形象。',
    ],
    zen: [
      '你的指尖缓缓拂过脊背，像一阵温柔的晚风吹散了所有困意与尘埃。',
      '安静地伏在你掌心下听着彼此的呼吸，连时间都跟着放慢了脚步。',
      '被你轻柔地揉了揉耳朵，整只猫像融化的奶油一样松弛下来。',
      '指腹划过下巴的那一刻，仿佛有一道暖流顺着胡须传进了梦乡。',
      '不紧不慢地接受了你的抚摸，觉得这份静谧比什么都珍贵。',
    ],
  },
  brush: {
    soft: [
      '你拿小梳子一下一下帮我顺毛，舒服得我差点直接枕着你胳膊睡着。',
      '梳完毛觉得整只猫蓬松得像一朵刚晒过太阳的云，好想让你抱抱。',
      '被你细心打理过之后，连尾巴尖都变得亮晶晶、软绵绵的。',
      '梳齿轻轻滑过背脊的时候，我觉得自己是猫舍里最受宠的小宝贝。',
      '今天享受了专属美容护理，每一根绒毛都在悄悄向你道谢呢。',
    ],
    play: [
      '你帮我梳毛时我一边呼噜一边想扑梳子玩，结果毛居然梳得超顺滑！',
      '梳完毛照了照光，蓬松度直接拉满，感觉跑起来都更带风了！',
      '享受了一套高级理毛服务，连平时爱打结的小绒毛都乖乖听话啦。',
      '你帮我把背毛梳得油光水滑，感觉自己瞬间帅气值飙升！',
      '梳毛的时候舒服得脚趾都张开成了小梅花，恨不得再来一轮！',
    ],
    tsun: [
      '哼，看你梳毛这么小心翼翼没扯痛我，就勉强给你打个高分吧。',
      '本来不太乐意配合梳毛的，但梳完确实亮泽了不少，算你手艺过关。',
      '顺着毛发梳下来的感觉还不错，至少没有弄乱本猫精心打理的刘海。',
      '勉强坐端正让你梳完了背毛，下次记得耳后那边也要照顾到位哦。',
      '梳完毛确实神清气爽，看在你这么勤快的份上，允许你多夸我两句。',
    ],
    zen: [
      '梳齿沙沙掠过绒毛的声音格外催眠，像极了午后微风穿过林叶。',
      '被你耐心地梳理整齐后，整只猫焕然一新，连心境也跟着清亮起来。',
      '一场不疾不徐的梳毛仪式，把昨日的浮尘和倦意都一并梳散了。',
      '毛发变得如丝绸般柔顺贴服，坐在窗边发呆都更有格调了呢。',
      '任由你细细打理着每一缕绒毛，觉得这就是最治愈的日常片刻。',
    ],
  },
  fish: {
    soft: [
      '啊呜一口吃掉你递来的小鱼干，香香脆脆的味道在嘴里化开，幸福得直晃尾巴！',
      '接过小鱼干的时候轻轻舔了舔你的指尖，谢谢你总是记得给我留好吃的。',
      '小肚皮吃得暖呼呼、圆滚滚的，觉得你喂的小鱼干比别处香十倍。',
      '细细嚼完最后一口小鱼干，满足地舔舔嘴角，心里像开了朵小花。',
      '刚吃完你投喂的小鱼干，连呼噜声都带上了香甜的味道呢。',
    ],
    play: [
      '咔嚓咔嚓把小鱼干消灭得干干净净，本干饭小能手今天也是满分发挥！',
      '闻见小鱼干的香味瞬间满血起飞，吃完还意犹未尽地舔了好几遍小胡须！',
      '一条香喷喷的小鱼干下肚，感觉能量条直接冲破上限啦！',
      '接过小鱼干的那一秒两眼放光，三两口就吃出了过节的气势！',
      '美味的小鱼干成功补充了今日份快乐，吃完立刻想为你表演一个转圈圈！',
    ],
    tsun: [
      '哼，别以为一条小鱼干就能收买我——唔，味道确实还挺香的嘛。',
      '勉为其难收下了你的小鱼干，既然你这么有诚意，我就大方吃光好了。',
      '这条小鱼干的酥脆度勉强达标，下次记得照这个标准继续进贡。',
      '吃完小鱼干假装淡定地舔了舔爪子，其实心里早就给今天打满分了。',
      '虽然嘴上说着不饿，但身体还是很诚实地把小鱼干吃得一干二净。',
    ],
    zen: [
      '慢慢品尝完你递来的小鱼干，咸香回甘，觉得平凡日子也闪闪发亮。',
      '细嚼慢咽地享用了一份小鱼干茶点，唇齿留香，整只猫都安逸极了。',
      '吃下一条恰到好处的小鱼干，肚皮暖了，心也跟着妥帖下来。',
      '一尾小鱼干配一缕斜阳，这大概就是猫生里最踏实的小确幸吧。',
      '心满意足地收下这份美味馈赠，吃完正好惬意地舔毛小憩。',
    ],
  },
  toy: {
    soft: [
      '跟着你手里的逗猫棒轻轻扑了几下，虽然没次次抓到，但和你一起玩好开心。',
      '羽毛在空中晃来晃去的样子好可爱，我蹦起来碰了一下就忍不住冲你撒娇。',
      '和你玩逗猫棒玩到耳朵微微发热，累了就乖乖趴回你脚边喘口气。',
      '追着逗猫棒的小流苏转了好几个圈，回头看见你笑我也跟着开心起来。',
      '今天陪你玩了好一会儿逗猫棒，觉得只要是你陪着，什么游戏都超有趣。',
    ],
    play: [
      '对着空中的逗猫棒使出一记漂亮飞扑，精准按住羽毛的瞬间帅呆了！',
      '追着逗猫棒满屋子漂移急停，今天本猫的敏捷值绝对破了纪录！',
      '逗猫棒一晃起来就完全停不下来，左扑右跳玩了个淋漓尽致！',
      '腾空一跃稳稳抱住小羽毛，骄傲地叼着战利品在你面前晃了两圈！',
      '和逗猫棒大战了三百回合，玩得气喘吁吁却还想再来一局！',
    ],
    tsun: [
      '本来不想理那根晃来晃去的逗猫棒，结果它太挑衅了，只好出手教训一下。',
      '哼，我扑逗猫棒只是为了陪你解闷而已，才不是自己玩上头了呢。',
      '象征性地出爪按住了你的逗猫棒，顺便展示了一下本猫的敏捷身手。',
      '玩得太认真差点失态，赶紧坐回原地舔两下爪子假装一切都在掌控中。',
      '你挥逗猫棒的节奏还算有意思，明天本猫可以再赏脸陪你练两招。',
    ],
    zen: [
      '懒洋洋地伸出爪子轻拍了两下逗猫棒，重在参与，快乐不在于输赢。',
      '看着羽毛在光影里轻轻摇曳，偶尔优雅出爪点一下，倒也别有情趣。',
      '不紧不慢地追着逗猫棒走了几步，就当是今日份的饭后散步啦。',
      '轻巧地按住晃动的羽毛又松开，享受着和你一来一回的默契节奏。',
      '玩了一会儿逗猫棒便心满意足地趴下，运动量刚刚好。',
    ],
  },
};

/* ------------------------------- 6 个时段 × 季节/星期氛围 ------------------------------- */

const TIME_SLOTS = [
  {
    name: '清晨',
    scenes: [
      '清晨第一缕柔和的光斜斜落进窗台，猫舍里安静得能听见微风。',
      '早起伸了个大大的懒腰，窗外的露气还没散，屋里暖融融的。',
      '清晨的阳光把地板照成一块金黄吐司，我踩着碎光走了一圈。',
      '天刚亮不久，听见远处传来几声清脆鸟鸣，新的一天醒过来啦。',
      '清晨空气清清凉凉的，我蹲在窗边数着天边慢慢飘过的云朵。',
    ],
  },
  {
    name: '上午',
    scenes: [
      '上午的阳光正好铺满软垫，暖洋洋得让人忍不住想打个小呼噜。',
      '上午屋里亮堂堂的，浮尘在光柱里慢慢跳舞，看得我入了迷。',
      '上午的风轻轻掀起窗帘一角，带来了外面花草的淡淡清香。',
      '趁着上午阳光充足，我把常趴的小毯子晒得蓬松又暖和。',
      '上午的猫舍一片祥和，我巡视完窗台后挑了块最亮的地方坐下。',
    ],
  },
  {
    name: '午间',
    scenes: [
      '午间的阳光暖烘烘的，整间小屋都弥漫着适合打盹的慵懒气息。',
      '正午时分光线最满，我把自己晒成了一块香气四溢的小烤面包。',
      '午间屋里静悄悄的，连墙上的影子都缩成了一小团陪我发呆。',
      '中午的风带着一点暖意，我眯着眼听着屋里轻柔的动静。',
      '午间小憩醒来，迷迷糊糊揉了揉鼻尖，正好撞见最温柔的光线。',
    ],
  },
  {
    name: '午后',
    scenes: [
      '午后的光线变得像蜂蜜一样柔和，洒在窗台上慢悠悠地移动。',
      '下午茶时分到了，猫舍里安安静静的，格外适合发呆和想你。',
      '午后微风吹过窗棂，树影在墙上轻轻晃动，像在演一场默片。',
      '下午的时光走得慢慢的，我蜷在最喜欢的角落里听风声路过。',
      '斜阳把地毯染成了暖橘色，午后果然是一天里最治愈的时刻。',
    ],
  },
  {
    name: '傍晚',
    scenes: [
      '傍晚的晚霞把窗玻璃染成了温柔的蜜桃色，风也跟着凉爽起来。',
      '天色渐渐暗下去，小屋里的暖灯一亮起来，整颗心都跟着踏实了。',
      '黄昏时分蹲在窗台看云朵慢慢变成橘子汽水色，顺便等你回家。',
      '傍晚的风轻轻敲了敲玻璃，屋里暖烘烘的灯光像一个大大的拥抱。',
      '夕阳收起最后一缕金边，我守在最靠近门的地方等你推门进来。',
    ],
  },
  {
    name: '深夜',
    scenes: [
      '夜深了，窗外星光点点，小屋里只有柔和的夜灯陪着我们。',
      '夜晚万籁俱寂，听着屋里轻缓的呼吸声，觉得格外安心踏实。',
      '月光悄悄爬上窗台，我把尾巴严严实实卷在身旁，准备进入梦乡。',
      '深夜的风静悄悄的，我睁着亮晶晶的眼睛守着这间温暖的小屋。',
      '夜色像一块深蓝色的绒布，我窝在毯子里回味着今天的小确幸。',
    ],
  },
];

function timeSlotOf(hour) {
  if (hour >= 5 && hour < 9) return TIME_SLOTS[0];
  if (hour >= 9 && hour < 12) return TIME_SLOTS[1];
  if (hour >= 12 && hour < 14) return TIME_SLOTS[2];
  if (hour >= 14 && hour < 18) return TIME_SLOTS[3];
  if (hour >= 18 && hour < 21) return TIME_SLOTS[4];
  return TIME_SLOTS[5];
}

function seasonHintOf(month, dayOfWeek, hour, rng) {
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const isNight = hour >= 18 || hour < 6;
  const seasonPool = isNight
    ? month >= 3 && month <= 5
      ? ['春夜的风软软的', '晚风里带着一点淡淡花香', '窗外的春夜格外温柔']
      : month >= 6 && month <= 8
        ? ['夏夜的风凉丝丝的很舒服', '屋里安安静静的特别好睡', '夏日晚风轻轻拂过窗台']
        : month >= 9 && month <= 11
          ? ['秋夜微凉，最适合缩在暖灯下贴贴', '晚风里像飘着淡淡桂花香', '凉爽的夜色让人格外安心']
          : ['冬夜屋里暖呼呼的像个小被窝', '外面冷冰冰的，幸好这里有暖灯和你', '寒夜里缩成一团取暖最幸福了']
    : month >= 3 && month <= 5
      ? ['春风软软的', '空气里有点花香', '窗外春光正好']
      : month >= 6 && month <= 8
        ? ['屋里凉丝丝的很舒服', '蝉鸣听起来好催眠', '夏日的微风轻轻吹过']
        : month >= 9 && month <= 11
          ? ['秋风带着桂花般的暖意', '天高云淡真适合晒太阳', '微凉的天气最适合贴贴']
          : ['冬日晒着太阳格外幸福', '天气凉凉的，正好缩成一团取暖', '屋里暖呼呼的像个小被窝'];
  if (isWeekend && rng() < 0.45) {
    return pick(['今天是周末，能多陪你一会儿真好', '周末的时光总是走得格外温柔', '盼了一周的周末终于到啦'], rng);
  }
  return pick(seasonPool, rng);
}

/* ------------------------------- 基因特征自然语句生成 ------------------------------- */

function voicePhrase(voice) {
  const map = {
    '喵': '轻轻“喵”了一声',
    '软喵': '软绵绵地“喵～”了一声',
    '奶音': '用奶声奶气的嗓音叫了一声',
    '低吼': '压低嗓子轻轻呜噜了一声',
    '呼噜': '喉咙里滚出一连串小呼噜',
    '啾': '像小鸟一样“啾”地叫了一声',
    '喵呜': '拉长音“喵呜”了一声',
    '嗷': '奶凶地“嗷”了一小声',
    '哼唧': '小声哼唧了两下',
    '尖喵': '清脆地“喵！”了一声',
    '沙哑': '用微哑的小烟嗓喵了一下',
    '悦耳': '发出一声清亮悦耳的喵叫',
    '颤音': '带着可爱颤音“喵呜”了一声',
    '长喵': '拖着长长的尾音叫了一声',
    '短促': '干脆利落地短“喵”了一声',
    '无声': '悄悄张嘴比了个无声的“喵”',
  };
  return map[voice] || '轻轻喵了一声';
}

function collectTraitSnippets(dna, rng) {
  const g = geneMap(dna);
  const coat = LOCI[1].v[g.coat] || '奶油';
  const pattern = LOCI[2].v[g.pattern];
  const eyes = LOCI[4].v[g.eyes] || '琥珀';
  const ears = LOCI[6].v[g.ears];
  const tail = LOCI[7].v[g.tail];
  const fur = LOCI[12].v[g.fur];
  const headwear = LOCI[15].v[g.headwear];
  const neck = LOCI[16].v[g.neck];
  const horns = LOCI[17].v[g.horns];
  const wings = LOCI[18].v[g.wings];
  const halo = LOCI[19].v[g.halo];
  const socks = LOCI[26].v[g.socks];
  const tailTip = LOCI[27].v[g.tailTip];
  const voice = LOCI[30].v[g.voice] || '喵';
  const aura = LOCI[31].v[g.aura];

  const coatDesc = pattern && pattern !== '无' ? `${coat}色带${pattern}` : `${coat}色`;
  const snippets = [
    `我把${coatDesc}的毛舔得亮晶晶的，阳光照下来像镀了一层糖霜。`,
    `对着光眨了眨${eyes}色眼睛，觉得今天连镜子里的自己都特别可爱。`,
    `对着窗外微风${voicePhrase(voice)}，希望把好运顺着风吹到你身边。`,
  ];

  if (tail && tail !== '无尾') {
    snippets.push(`慢悠悠甩了甩${tail}尾巴${tailTip && tailTip !== '同色' ? `，${tailTip}尾尖在光里一闪一闪的` : ''}，心情美滋滋的。`);
  }
  if (ears && ears !== '尖立') {
    snippets.push(`轻轻抖了抖一对${ears}，听见你的脚步声就立刻精神了起来。`);
  }
  if (fur && (fur === '蓬松' || fur === '云朵' || fur === '丝绸' || fur === '长毛' || fur === '超长' || fur === '绒毛')) {
    snippets.push(`今天这身${fur}质感格外松软，抱起来一定像一团刚出炉的棉花糖。`);
  }
  if (headwear && headwear !== '无') {
    snippets.push(`特意歪着头整理了一下头上的${headwear}，今天也要漂漂亮亮见你！`);
  }
  if (neck && neck !== '无') {
    snippets.push(`晃了晃脖子上的${neck}，觉得自己今天简直是猫舍里的时尚担当。`);
  }
  if (socks && socks !== '无') {
    snippets.push(`认真把小爪子上的${socks}理得干干净净，踩在地板上哒哒响。`);
  }
  if (wings && wings !== '无') {
    snippets.push(`悄悄扑棱了两下背后的${wings}，差点真把自己带离地毯半厘米。`);
  }
  if (halo && halo !== '无') {
    snippets.push(`头顶的${halo}今天亮得格外温柔，照得连手账本边缘都暖融融的。`);
  }
  if (horns && horns !== '无') {
    snippets.push(`小心翼翼护好额头上的${horns}，可不能在撒娇蹭你时不小心顶到啦。`);
  }
  if (aura && aura !== '无') {
    snippets.push(`周身泛着淡淡的${aura}气场，连路过的小光斑都绕着我打转呢。`);
  }

  // 优先有独特配饰/稀有部位的片段，但仍保留随机性
  return pick(snippets, rng);
}

/* ------------------------------- 生态片段（室友 / 下午茶 / 亲密度） ------------------------------- */

function roommateSnippet(roommate, voiceGroup, rng) {
  if (!roommate) return '';
  const pools = {
    soft: [
      `刚刚和「${roommate}」并排在窗台晒了会儿太阳，但心里最想贴的还是你。`,
      `和「${roommate}」互相舔了舔脑门，约定好晚上一起在门口等你。`,
      `「${roommate}」分了我半块阳光地毯，我们俩排排坐着发了好久呆。`,
    ],
    play: [
      `和「${roommate}」围绕一只空纸箱展开了激烈争夺，最后决定轮流当国王！`,
      `拉着「${roommate}」在猫舍追着光斑跑了两圈，把屋里气氛炒得热热闹闹的。`,
      `偷偷拍了拍「${roommate}」的尾巴然后假装看风景，差点没憋住笑！`,
    ],
    tsun: [
      `「${roommate}」老想来抢我的专属晒太阳位子，被我一个眼神优雅劝退了。`,
      `虽然和「${roommate}」偶尔拌两句嘴，但你回来时我们还是齐刷刷看向门口。`,
      `刚才看「${roommate}」在卖萌，哼，论可爱程度还是本猫略胜一筹吧。`,
    ],
    zen: [
      `和「${roommate}」隔着半米同步打了个哈欠，猫舍的默契就是这么神奇。`,
      `靠在「${roommate}」旁边听了一会儿风声，两只猫一起把午后过成了诗。`,
      `看着「${roommate}」在旁边打盹，我也跟着安心地把爪子揣了起来。`,
    ],
  };
  return pick(pools[voiceGroup] || pools.soft, rng);
}

function bondOrFeastSnippet(catName, ctx, voiceGroup, rng) {
  const treats = Array.isArray(ctx.feastNames) ? ctx.feastNames.filter(Boolean) : [];
  if (treats.length && rng() < 0.55) {
    const t = pick(treats, rng);
    const feastLines = [
      `突然又回味起上次你请我吃的「${t}」，甜丝丝的味道到现在都还记得呢。`,
      `在手账本上画了一小块「${t}」，那是我们之间最香甜的下午茶记忆。`,
      `一想到曾和你一起分享过「${t}」，尾巴尖就忍不住快乐地轻晃起来。`,
    ];
    return pick(feastLines, rng);
  }

  const lv = Number(ctx.careLevel || 1);
  if (lv >= 7) {
    const deep = [
      `不知不觉已经陪你走过这么多天，现在的我只要听见呼吸声就能认出你。`,
      `「${catName}」的手账已经写得厚厚一叠，每一页的关键词都是你的温柔。`,
      `和你心有灵犀的感觉真奇妙，你还没伸手，我的呼噜就已经提前响起来啦。`,
    ];
    return pick(deep, rng);
  }
  if (lv >= 4) {
    const mid = [
      `感觉和你越来越有默契了，连你回家推门的轻重我都能一眼听出来。`,
      `以前还会害羞躲一下，现在已经彻底习惯把最软的一面留给你啦。`,
      `在「${ctx.houseName || '暖暖猫舍'}」住得越久，越觉得遇见你是件超级幸运的事。`,
    ];
    return pick(mid, rng);
  }
  const early = [
    `正在一点一点熟悉你的作息和气息，觉得未来的每一天都很值得期待。`,
    `记下刚住进「${ctx.houseName || '暖暖猫舍'}」的新鲜心情：这里比想象中更暖和。`,
    `虽然认识的时间还不算太长，但我已经悄悄把你放进最信任的名单里啦。`,
  ];
  return pick(early, rng);
}

/* ------------------------------- 文本长度控制与历史相似度防重 ------------------------------- */

function trimToLimit(text, limit = MAX_DIARY_LEN) {
  const chars = [...text.replace(/\s+/g, ' ').trim()];
  if (chars.length <= limit) return chars.join('');
  // 尽量在句号/感叹号/问号/逗号处截断，避免半句话
  const slice = chars.slice(0, limit).join('');
  const cut = Math.max(
    slice.lastIndexOf('。'),
    slice.lastIndexOf('！'),
    slice.lastIndexOf('？'),
    slice.lastIndexOf('♪'),
    slice.lastIndexOf('♡'),
    slice.lastIndexOf('✦'),
  );
  if (cut >= Math.floor(limit * 0.55)) return slice.slice(0, cut + 1);
  return slice;
}

function bigramsOf(str) {
  const s = [...String(str || '').replace(/[，。！？、；：“”‘’「」…\s]/g, '')];
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s[i] + s[i + 1]);
  return set;
}

function overlapScore(candidate, recentTexts) {
  if (!recentTexts || !recentTexts.length) return 0;
  const candBi = bigramsOf(candidate);
  const candPrefix = [...candidate].slice(0, 8).join('');
  let worst = 0;
  for (const prev of recentTexts) {
    if (!prev) continue;
    if (prev === candidate) return 10;
    let score = 0;
    const prevPrefix = [...prev].slice(0, 8).join('');
    if (candPrefix === prevPrefix) score += 2.0;
    const prevBi = bigramsOf(prev);
    if (candBi.size && prevBi.size) {
      let common = 0;
      for (const b of candBi) if (prevBi.has(b)) common++;
      score += common / Math.min(candBi.size, prevBi.size);
    }
    if (score > worst) worst = score;
  }
  return worst;
}

/* ------------------------------- 6 种手账体裁拼装 ------------------------------- */

function buildCandidate(catName, dna, ctx, rng, styleIdx) {
  const en = isEn();
  const g = geneMap(dna);
  const temperIdx = g.temper || 0;
  const tBank = en ? TEMPER_DIARY_EN : TEMPER_DIARY;
  const aBank = en ? ACTION_LINES_EN : ACTION_LINES;
  const sBank = en ? TIME_SLOTS_EN : TIME_SLOTS;
  const temper = tBank[temperIdx] || tBank[0];
  const vg = VOICE_GROUP[temperIdx] || 'soft';
  const action = aBank[ctx.action] ? ctx.action : 'pet';

  const now = ctx.now instanceof Date ? ctx.now : new Date();
  const h = now.getHours();
  const slotIdx = h >= 5 && h < 9 ? 0 : h >= 9 && h < 12 ? 1 : h >= 12 && h < 14 ? 2 : h >= 14 && h < 18 ? 3 : h >= 18 && h < 21 ? 4 : 5;
  const slot = sBank[slotIdx] || sBank[0];
  const seasonHint = en
    ? seasonHintEn(now.getMonth() + 1, now.getDay(), h, rng)
    : seasonHintOf(now.getMonth() + 1, now.getDay(), h, rng);

  const sceneLine = pick(slot.scenes, rng);
  const openLine = pick(temper.openings, rng);
  const actionLine = pick(aBank[action][vg], rng);
  const closeLine = pick(temper.closings, rng);
  const traitLine = en ? collectTraitSnippetsEn(dna, rng) : collectTraitSnippets(dna, rng);

  const roommates = Array.isArray(ctx.roommates) ? ctx.roommates.filter((n) => n && n !== catName) : [];
  const roommate = roommates.length ? pick(roommates, rng) : '';
  const mateLine = en ? roommateSnippetEn(roommate, vg, rng) : roommateSnippet(roommate, vg, rng);
  const bondLine = en ? bondOrFeastSnippetEn(catName, ctx, rng) : bondOrFeastSnippet(catName, ctx, vg, rng);

  const actionMoods = en
    ? {
      pet: ['Purring', 'Spoiled'],
      brush: ['Fluffy', 'Gleaming'],
      fish: ['Full & Happy', 'Crunchy'],
      toy: ['Hyped', 'Agile'],
    }
    : {
      pet: ['呼噜噜', '被宠坏啦'],
      brush: ['蓬松闪亮', '顺毛舒服'],
      fish: ['干饭满足', '香香脆脆'],
      toy: ['玩疯啦', '身手敏捷'],
    };
  const moodPool = [...temper.moods, ...(actionMoods[action] || [])];
  const mood = pick(moodPool, rng);

  const joiner = en ? ' ' : '';
  let text = '';
  switch (styleIdx % 6) {
    case 0:
      text = `${sceneLine}${joiner}${actionLine}${joiner}${closeLine}`;
      break;
    case 1:
      text = `${openLine}${joiner}${traitLine}${joiner}${actionLine}`;
      break;
    case 2:
      text = mateLine
        ? `${mateLine}${joiner}${actionLine}${joiner}${closeLine}`
        : `${seasonHint}${en ? '. ' : '，'}${traitLine}${joiner}${closeLine}`;
      break;
    case 3:
      text = `${slot.name}${en ? ' · ' : '，'}${seasonHint}${en ? '. ' : '。'}${traitLine}${joiner}${actionLine}`;
      break;
    case 4:
      text = `${bondLine}${joiner}${actionLine}${joiner}${closeLine}`;
      break;
    default: {
      if (en) {
        const actTag = { pet: 'warm head pats', brush: 'fluffy brushing', fish: 'crispy dried fish', toy: 'feather wand battle' }[action];
        const coat = alleleLabel(LOCI[1], g.coat) || 'Cream';
        const miniItems = [
          `toasted my ${coat} fur`,
          mateLine ? `daydreamed with ${roommate}` : `listened to the breeze`,
          `missed you 3 times`,
          `made paw biscuits`,
        ];
        text = `${catName}'s ${slot.name} log: (1) ${pick(miniItems, rng)} (2) ${actTag}. ${closeLine}`;
      } else {
        const actTag = { pet: '收获超暖摸摸', brush: '完成蓬松理毛', fish: '炫完香脆小鱼干', toy: '大战逗猫棒' }[action];
        const coat = LOCI[1].v[g.coat] || '奶油';
        const miniItems = [
          `晒暖${coat}色绒毛`,
          mateLine ? `和「${roommate}」贴窗发呆` : `在${slot.name}听风发呆`,
          `悄悄想你 3 次`,
          `把爪子揣成小面包`,
          `对着光斑挥出猫猫拳`,
        ];
        const itemA = pick(miniItems, rng);
        text = `「${catName}」${slot.name}打卡：①${itemA} ②${actTag}。${closeLine}`;
      }
      break;
    }
  }

  return { text: trimToLimit(text, en ? MAX_DIARY_LEN_EN : MAX_DIARY_LEN), mood };
}

/**
 * 生成高多样性小猫手账日记
 * @param {string} catName
 * @param {Uint8Array|number[]} dna
 * @param {{
 *   action?: 'pet'|'brush'|'fish'|'toy',
 *   careLevel?: number,
 *   feastNames?: string[],
 *   roommates?: string[],
 *   houseName?: string,
 *   recentTexts?: string[],
 *   recentMoods?: string[],
 *   now?: Date,
 * }} [ctx]
 */
export function generateDiaryEntry(catName, dna, ctx = {}) {
  const now = ctx.now instanceof Date ? ctx.now : new Date();
  const dateKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const recentTexts = Array.isArray(ctx.recentTexts) ? ctx.recentTexts : [];
  const recentMoods = Array.isArray(ctx.recentMoods) ? ctx.recentMoods : [];

  const baseSeed = fnv1a(
    `${dateKey}|${dnaHexCompact(dna)}|${ctx.action || 'pet'}|${recentTexts.length}|${catName || ''}`,
  );
  const rng = makeRng(baseSeed);

  // 生成 8 个跨体裁候选，选出与近期日记重合度最低且字数最饱满的一条
  const startStyle = Math.floor(rng() * 6);
  let best = null;
  let bestScore = Infinity;

  for (let i = 0; i < 8; i++) {
    const styleIdx = (startStyle + i) % 6;
    const cand = buildCandidate(catName || (isEn() ? 'Kitty' : '小猫'), dna, ctx, rng, styleIdx);
    let score = overlapScore(cand.text, recentTexts);
    if (recentMoods.includes(cand.mood)) score += 0.35;
    // 偏好 42~108 字的舒展篇幅
    const len = [...cand.text].length;
    if (len < 32) score += 0.5;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
    if (score === 0) break;
  }

  return best || buildCandidate(catName || (isEn() ? 'Kitty' : '小猫'), dna, ctx, rng, 0);
}
