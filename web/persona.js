// 暖暖猫舍 — 性格人格、名字灵感、隐性基因分析、图鉴羁绊与手账日记引擎

import { LOCI, weightOf, tierOf, locusLabel, alleleLabel } from './loci.js';
import { traitsOf, geneMap, expressedAllele } from './gene.js';
import { isEn, pick } from './i18n.js';
export { generateDiaryEntry } from './diary.js';

/* ------------------------------- 16 种性情（loci.js #29）人格库 ------------------------------- */

export const TEMPER_PROFILES = [
  {
    name: '温顺', nameEn: 'Gentle', tag: '暖心棉球', tagEn: 'Warm Cottonball', cls: 'tp-warm', anim: 'pet-nuzzle',
    bio: '性格像晒过太阳的棉被一样柔软，你一回家它就会轻轻蹭到脚边。',
    bioEn: 'Soft as a sun-warmed quilt—nuzzles right up to your ankles the moment you walk in.',
    lines: ['呼噜呼噜，你手心好暖呀', '陪着你就很安心呢～', '乖乖坐好等你摸头', '今天辛苦啦，贴贴充电♡', '慢一点，好舒服呀', '永远都在窗台等你回来'],
    linesEn: ['Purr purr, your palms are so warm~', 'Being with you feels so peaceful~', 'Sitting nicely for head pats', 'Long day? Let me recharge you with cuddles ♡', 'Slower, that feels so nice~', 'Always waiting by the windowsill for you'],
  },
  {
    name: '好奇', nameEn: 'Curious', tag: '探险雷达', tagEn: 'Explorer Radar', cls: 'tp-sky', anim: 'pet-squish',
    bio: '耳朵总在捕捉空气里的新鲜动静，任何飘过的光斑都能玩半小时。',
    bioEn: 'Ears always tuned to every rustle—can chase a single sunbeam for half an hour.',
    lines: ['咦？你的手指上有香味！', '窗外那朵云像不像小鱼干？', '再戳我一下试试看嘛♪', '刚刚是不是有蝴蝶飞过？', '今天猫舍有什么新八卦呀', '盯——你在看哪只小猫呢？'],
    linesEn: ['Ooh? Your fingers smell yummy!', 'Doesn’t that cloud look like a dried fish?', 'Boop me one more time ♪', 'Did a butterfly just flutter past?', 'Any fresh gossip in the cattery today?', 'Stare—which kitty are you looking at?'],
  },
  {
    name: '傲娇', nameEn: 'Tsundere', tag: '口嫌体正直', tagEn: 'Secretly Soft', cls: 'tp-berry', anim: 'pet-proud',
    bio: '嘴上说着不给摸，尾巴却诚实地翘成问号，偷偷把肚皮偏向你。',
    bioEn: 'Pretends not to want pets, yet curls its tail in a question mark and leans in anyway.',
    lines: ['哼，只准摸三下哦！', '才、才不是因为想你才蹭过来的', '手艺还行吧，勉强呼噜一声', '不许摸完就去撸别家小猫！', '哼唧，下巴那边漏掉了啦', '好吧…今天就特别允许你贴贴'],
    linesEn: ['Hmph, only three pats allowed!', 'I-it’s not like I missed you or anything!', 'Not bad… I suppose I’ll purr once', 'Don’t you dare pet other cats right after me!', 'Hey, you missed under my chin!', 'Fine… special cuddle pass granted today'],
  },
  {
    name: '慵懒', nameEn: 'Lazy', tag: '午睡冠军', tagEn: 'Nap Champion', cls: 'tp-honey', anim: 'pet-nuzzle',
    bio: '最擅长在阳光最暖的角落摊成一块小猫饼，连打哈欠都慢半拍。',
    bioEn: 'Expert at melting into a loaf in the sunniest corner, even yawning in slow motion.',
    lines: ['唔…再睡五分钟嘛～', '今天也适合一起躺平发呆', '帮我揉揉耳朵，好困哦', '阳光刚刚好，别催我起床', '呼噜…已经进入梦乡 80%', '下班就该像我一样摊着'],
    linesEn: ['Mmm… five more minutes~', 'Perfect day for doing absolutely nothing together', 'Rub my ears please, so sleepy…', 'The sun is just right, don’t rush me up', 'Purr… 80% into dreamland', 'Clock out and loaf just like me'],
  },
  {
    name: '活泼', nameEn: 'Playful', tag: '元气小炮弹', tagEn: 'Bundle of Energy', cls: 'tp-coral', anim: 'pet-squish',
    bio: '猫舍里的气氛担当，看见你推门就一路小碎步蹦跶过来打招呼。',
    bioEn: 'The life of the cattery—trots straight to the door bouncing the second you arrive.',
    lines: ['呀呼！主人终于来玩啦！', '快拿出逗猫棒，我准备好了！', '蹦蹦跳跳！今天能量满格♪', '贴贴！转个圈给你看！', '再来一次再来一次！', '有你在每天都像过节一样开心'],
    linesEn: ['Yay! You’re finally here to play!', 'Grab the feather wand, I’m ready!', 'Bounce bounce! Full battery today ♪', 'Cuddle! Watch me do a spin!', 'Again, again!', 'Every day with you feels like a party'],
  },
  {
    name: '高冷', nameEn: 'Aloof', tag: '清冷贵气', tagEn: 'Cool Aristocrat', cls: 'tp-iris', anim: 'pet-proud',
    bio: '自带清冷滤镜的小贵族，但夜深人静时会悄悄蜷在你键盘旁边。',
    bioEn: 'Carries an effortless noble aura, yet quietly curls up by your keyboard late at night.',
    lines: ['……允许你轻轻顺一下毛', '保持优雅，不要揉乱我刘海', '嗯，你的温度还算合格', '别误会，我只是路过顺便蹭你', '今天的月色不错，陪我坐会儿', '只对你一个人放松警惕'],
    linesEn: ['…You may gently smooth my fur', 'Stay graceful—don’t mess up my bangs', 'Hmm, your hand warmth is acceptable', 'Don’t flatter yourself, I was just passing by', 'The moonlight is lovely—sit with me a while', 'You’re the only one I let my guard down for'],
  },
  {
    name: '黏人', nameEn: 'Clingy', tag: '小挂件本猫', tagEn: 'Velcro Kitty', cls: 'tp-berry', anim: 'pet-nuzzle',
    bio: '恨不得 24 小时挂在你袖口上的甜心宝宝，最喜欢听你叫它名字。',
    bioEn: 'Wants to cling to your sleeve 24/7—loves nothing more than hearing you call its name.',
    lines: ['贴贴！不许走嘛～', '最最最喜欢你啦♡', '抱抱我，举高高！', '离开一分钟就想你十次了', '手借我当小枕头好不好', '呼噜呼噜，全世界最好的人是你'],
    linesEn: ['Cuddle! Don’t leave~', 'I love you the mostest ♡', 'Hold me! Uppy!', 'Gone one minute and I missed you ten times', 'Lend me your hand as a tiny pillow?', 'Purr purr, you’re my favorite human in the world'],
  },
  {
    name: '贪吃', nameEn: 'Foodie', tag: '干饭小能手', tagEn: 'Snack Connoisseur', cls: 'tp-honey', anim: 'pet-squish',
    bio: '听见袋子沙沙响就能 0.1 秒瞬移，心里装着满满的小鱼干菜单。',
    bioEn: 'Teleports in 0.1s at the crinkle of a treat bag, dreaming of an endless dried-fish menu.',
    lines: ['手心有小鱼干的味道吗？', '摸一下换半根猫条，成交！', '肚子发出咕噜噜的预告了', '听说猫舍新到了草莓罐头？', '再宠我一下，顺便加个餐嘛', '吃饱喝足才能长得更圆润呀'],
    linesEn: ['Do your hands smell like dried fish?', 'One pet for half a treat stick—deal!', 'My tummy just rumbled a snack preview', 'Heard we got new strawberry cans?', 'Spoil me a little—with extra snacks!', 'Well-fed kitties grow extra round and cute'],
  },
  {
    name: '胆小', nameEn: 'Shy', tag: '害羞小团子', tagEn: 'Bashful Puff', cls: 'tp-sky', anim: 'pet-shy',
    bio: '遇到陌生人会先躲进抱枕后，但只要听见你的声音就会探出小脑袋。',
    bioEn: 'Peeks from behind cushions around strangers, but pops right out at the sound of your voice.',
    lines: ['呜…轻轻的哦，有点痒', '只要是你，我就不怕啦', '可以躲在你怀里一会儿吗？', '小耳朵抖抖…好喜欢你摸摸', '慢慢靠近你，贴一下下♡', '你手心好有安全感呀'],
    linesEn: ['Mew… gentle please, it tickles', 'As long as it’s you, I’m not scared', 'Can I hide in your arms for a bit?', 'Ears twitching… I really love your pats', 'Tip-toeing closer for a tiny nuzzle ♡', 'Your hands feel so safe'],
  },
  {
    name: '勇敢', nameEn: 'Brave', tag: '小小守护神', tagEn: 'Little Guardian', cls: 'tp-coral', anim: 'pet-squish',
    bio: '虽然个头小小一只，却总爱挺起胸脯守在猫舍门口保护大家。',
    bioEn: 'Tiny in size, huge in heart—puffs out its chest to guard the cattery door for everyone.',
    lines: ['放心吧，猫舍由我来守护！', '今天的不开心交给我打跑！', '摸摸头，本骑士继续巡逻！', '有我在，绝不让坏情绪靠近你', '挺起小胸脯接受表扬♪', '击个猫爪，明天也要加油！'],
    linesEn: ['Relax, the cattery is under my protection!', 'Leave today’s bad vibes to me—I’ll chase them off!', 'Head pat received—Sir Kitty resumes patrol!', 'No gloomy moods get past me!', 'Chest puffed out, ready for praise ♪', 'High paw! Let’s rock tomorrow too!'],
  },
  {
    name: '狡黠', nameEn: 'Clever', tag: '机灵小狐狸', tagEn: 'Clever Fox', cls: 'tp-iris', anim: 'pet-proud',
    bio: '眼神里藏着狡黠的小机灵，总能精准拿捏你最心软的撒娇角度。',
    bioEn: 'Sparkle of mischief in its eyes—knows the exact head-tilt angle that melts your heart.',
    lines: ['嘻嘻，又被我骗到摸摸啦', '歪个头就能收获双倍偏爱对吧', '猜猜我把小鱼干藏哪儿了？', '悄悄说，我比旁边那只更可爱哦', '被你发现我的小心思啦♪', '眨眨眼，今晚加餐就靠你了'],
    linesEn: ['Hehe, tricked you into another pet!', 'A head tilt equals double affection, right?', 'Guess where I hid the dried fish?', 'Psst, I’m cuter than the kitty next to me', 'Caught me red-pawed ♪', 'Wink—counting on you for extra dinner tonight'],
  },
  {
    name: '呆萌', nameEn: 'Derpy', tag: '天然小迷糊', tagEn: 'Sweet Airhead', cls: 'tp-warm', anim: 'pet-squish',
    bio: '脑袋里偶尔会响起加载中的小圆圈，连踩奶都会不小心踩到自己尾巴。',
    bioEn: 'Buffering icon occasionally spins in its head—sometimes kneads its own tail by mistake.',
    lines: ['喵？刚刚是谁摸了我呀', '大脑加载中…总之先呼噜！', '诶嘿，好舒服忘记要干嘛了', '呆呆看着你，眼睛亮晶晶', '尾巴自己动起来了，不是我干的', '贴贴～（慢半拍蹭回来）'],
    linesEn: ['Mew? Who just petted me?', 'Brain buffering… purring anyway!', 'Hehe, so comfy I forgot what I was doing', 'Staring blankly at you with sparkly eyes', 'My tail moved on its own, wasn’t me!', 'Nuzzle~ (delayed by half a beat)'],
  },
  {
    name: '优雅', nameEn: 'Graceful', tag: '下午茶名媛', tagEn: 'Tea-Time Noble', cls: 'tp-berry', anim: 'pet-proud',
    bio: '坐姿永远端正、前爪永远并拢，像是从法式甜品绘本里走出来的名媛。',
    bioEn: 'Always sits poised with neat front paws, straight out of a Parisian patisserie storybook.',
    lines: ['午后茶点时间，谢谢你的轻抚', '顺着毛发梳下来，十分惬意呢', '仪态满分，心情也满分♪', '愿你的今天如暖茶般温柔', '轻轻碰一下指尖，以示问候', '和你共度的时光最精致了'],
    linesEn: ['Afternoon tea time—thank you for the gentle stroke', 'Brushing along the coat feels exquisite', '10/10 posture, 10/10 mood ♪', 'May your day be as gentle as warm tea', 'A delicate tap of the fingertip in greeting', 'Time spent with you is always the finest'],
  },
  {
    name: '暴躁', nameEn: 'Feisty', tag: '炸毛小辣椒', tagEn: 'Spicy Pepper', cls: 'tp-coral', anim: 'pet-proud',
    bio: '一点就炸的小辣椒脾气，但只要顺毛摸三下就会瞬间软成小糯米糍。',
    bioEn: 'Fiery little pepper at first, but three gentle strokes turn it into squishy mochi.',
    lines: ['喂！别突然戳我圆脸啦！', '嗷呜…等等，这个力度还不错', '脾气坏是因为你太久没来看我！', '哼，看在罐头份上原谅你了', '别停啊！刚觉得舒服呢！', '凶巴巴地蹭你手心一下'],
    linesEn: ['Hey! Don’t poke my chubby cheeks out of nowhere!', 'Rawr… wait, that pressure is actually nice', 'I’m grumpy because you took forever to visit!', 'Hmph, forgiven—for the sake of canned treats', 'Don’t stop! It just got good!', 'Fiercely headbutts your palm'],
  },
  {
    name: '神秘', nameEn: 'Mysterious', tag: '星月占卜师', tagEn: 'Starlight Oracle', cls: 'tp-iris', anim: 'pet-shy',
    bio: '仿佛听得懂星辰和风铃的密语，总在你最需要安慰的时刻准确出现。',
    bioEn: 'Seems to understand the whispers of stars and wind chimes—always appears right when you need comfort.',
    lines: ['我占卜到你今天会有小确幸✦', '嘘，听见星星落进窗台了吗？', '我们的相遇早就写在星图里', '指尖传来温暖的魔法波动～', '今晚的梦境会甜甜的哦', '把烦恼交给月光，睡个好觉'],
    linesEn: ['My reading foretells a sweet surprise today ✦', 'Shh—hear the stars landing on the windowsill?', 'Our meeting was written in the star chart', 'Warm magic ripples from your fingertips~', 'Tonight’s dreams will be extra sweet', 'Leave your worries to the moonlight and rest'],
  },
  {
    name: '佛系', nameEn: 'Zen', tag: '禅意小团子', tagEn: 'Zen Loaf', cls: 'tp-warm', anim: 'pet-nuzzle',
    bio: '不争不抢、情绪极稳，是猫舍里最擅长帮打工人松弛神经的治愈大师。',
    bioEn: 'Unbothered and serene—the cattery’s resident mindfulness master for stressed humans.',
    lines: ['莫慌，天大的事不如先吸口猫', '一切都是最好的安排，喵～', '吸气、呼气、呼噜呼噜', '不卷了，今天陪我发会儿呆吧', '随缘贴贴，心情放轻松', '人间值得，小鱼干也值得'],
    linesEn: ['No panic—pet a cat before tackling big things', 'Everything unfolds as it should, meow~', 'Breathe in, breathe out, purr purr', 'No hustle today—zone out with me for a bit', 'Casual cuddles, easy mind', 'Life is sweet, and so are dried fish'],
  },
];

export function personaOf(dna) {
  const g = geneMap(dna);
  const raw = TEMPER_PROFILES[g.temper] || TEMPER_PROFILES[0];
  const temper = isEn()
    ? { ...raw, name: raw.nameEn, tag: raw.tagEn, bio: raw.bioEn, lines: raw.linesEn }
    : raw;
  const voice = alleleLabel(LOCI[30], g.voice) || pick('喵', 'Meow');
  const coat = alleleLabel(LOCI[1], g.coat) || pick('奶油', 'Cream');
  const eyes = alleleLabel(LOCI[4], g.eyes) || pick('琥珀', 'Amber');
  const head = g.headwear ? alleleLabel(LOCI[15], g.headwear) : '';
  const summary = isEn()
    ? `${coat} coat, ${eyes} eyes${head ? ` with ${head}` : ''} · ${temper.bio}`
    : `${head ? `戴着${head}的` : ''}${coat}色${eyes}瞳小猫 · ${temper.bio}`;
  return {
    temperIdx: g.temper,
    voiceIdx: g.voice,
    temper,
    voice,
    summary,
  };
}

/* ------------------------------- 高颜值女性向名字灵感池（全部 ≤ 5 汉字 / ≤ 15 字节 UTF-8） ------------------------------- */

export const NAME_IDEAS = [
  '芋泥波波', '芝士奶盖', '桃桃乌龙', '焦糖布丁', '抹茶大福', '草莓麻薯',
  '海盐芝士', '杨枝甘露', '桂花酒酿', '杏仁豆腐', '奶油泡芙', '红豆年糕',
  '小熊软糖', '云朵舒芙', '蜜桃冰茶', '可可松露', '樱花奶冻', '白桃慕斯',
  '糯米团子', '花生汤圆', '栗子蒙布', '香草拿铁', '蜂蜜柚子', '牛乳冰沙',
  '星月泡泡', '月见团子', '落樱时节', '微风铃兰', '奶糖喵呜', '软绵绵',
  '小酥饼', '小橘灯', '棉花糖', '甜豆花', '奶酪卷', '青提冻冻',
];

export const NAME_IDEAS_EN = [
  'Mochi', 'Pudding', 'Latte', 'Boba', 'Tiramisu', 'Macaron',
  'Matcha', 'Caramel', 'Peach', 'Waffle', 'Croissant', 'Biscuit',
  'Meringue', 'Truffle', 'Gelato', 'Sorbet', 'Muffin', 'Cupcake',
  'Chai', 'Honey', 'Cinnamon', 'Nutmeg', 'Vanilla', 'Maple',
  'Cloud', 'Starlight', 'Moonbeam', 'Blossom', 'Breeze', 'Daisy',
  'Scone', 'Tangerine', 'Marshmallow', 'Custard', 'Swiss Roll', 'Yuzu',
];

export function randomCuteName(exclude = '') {
  const list = isEn() ? NAME_IDEAS_EN : NAME_IDEAS;
  const pool = list.filter((n) => n !== exclude);
  return pool[Math.floor(Math.random() * pool.length)] || list[0];
}

/* ------------------------------- 隐性基因小秘密 & 繁育缘分预告 ------------------------------- */

/** 提取一只猫最稀有的 2–3 条隐性基因（让“普通外表藏着稀有潜力”一目了然） */
export function hiddenSecretsOf(dna, limit = 3) {
  const t = traitsOf(dna);
  const recList = t.list
    .filter((x) => x.recIdx > 0 || x.kind === 'color')
    .map((x) => {
      const locus = LOCI[x.i];
      const recWeight = weightOf(locus, x.recIdx);
      return {
        i: x.i,
        key: x.key,
        zh: x.zh,
        label: locusLabel(locus),
        rec: x.rec,
        recLabel: alleleLabel(locus, x.recIdx),
        recIdx: x.recIdx,
        recWeight,
        tier: tierOf(recWeight),
        sameAsDom: x.recIdx === x.domIdx,
      };
    })
    .filter((x) => x.recWeight <= 6 && !x.sameAsDom)
    .sort((a, b) => a.recWeight - b.recWeight);

  return recList.slice(0, limit);
}

/** 繁育缘分分析：高颜值显性亮点 + 隐性基因彩蛋觉醒预告 + 契合度 */
export function breedForecast(dnaA, dnaB) {
  const tA = traitsOf(dnaA);
  const tB = traitsOf(dnaB);

  // 1) 亮点显性特征（优先装饰、毛色、瞳色、花纹、光环、翅膀）
  const priorityKeys = new Set(['coat', 'eyes', 'eyeShape', 'pattern', 'headwear', 'wings', 'halo', 'horns', 'tail', 'ears', 'bg', 'neck']);
  const domHighlights = [];
  const hiddenSurprises = [];

  for (let i = 0; i < LOCI.length; i++) {
    const locus = LOCI[i];
    const a = tA.list[i];
    const b = tB.list[i];
    if (priorityKeys.has(locus.k)) {
      if (a.weight <= 5 && a.dom !== '无') domHighlights.push({ zh: a.zh, label: locusLabel(locus), val: alleleLabel(locus, a.domIdx), tier: a.tier, weight: a.weight });
      if (b.weight <= 5 && b.dom !== '无' && b.domIdx !== a.domIdx) {
        domHighlights.push({ zh: b.zh, label: locusLabel(locus), val: alleleLabel(locus, b.domIdx), tier: b.tier, weight: b.weight });
      }
    }

    const wRecA = weightOf(locus, a.recIdx);
    const wRecB = weightOf(locus, b.recIdx);
    if (wRecA <= 4 && a.rec !== '无' && a.recIdx !== a.domIdx) {
      hiddenSurprises.push({ zh: a.zh, label: locusLabel(locus), val: alleleLabel(locus, a.recIdx), tier: tierOf(wRecA), weight: wRecA, both: a.recIdx === b.recIdx });
    }
    if (wRecB <= 4 && b.rec !== '无' && b.recIdx !== b.domIdx && b.recIdx !== a.recIdx) {
      hiddenSurprises.push({ zh: b.zh, label: locusLabel(locus), val: alleleLabel(locus, b.recIdx), tier: tierOf(wRecB), weight: wRecB, both: false });
    }
  }

  domHighlights.sort((x, y) => x.weight - y.weight);
  hiddenSurprises.sort((x, y) => (y.both ? 1 : 0) - (x.both ? 1 : 0) || x.weight - y.weight);

  // 计算温暖缘分契合度（82%~99%，偏向正向鼓励体验）
  let diffCount = 0;
  for (let i = 0; i < 32; i++) if (dnaA[i] !== dnaB[i]) diffCount++;
  const avgRarity = (tA.rarity + tB.rarity) / 2;
  const score = Math.min(
    99,
    Math.max(82, Math.round(80 + (diffCount / 32) * 10 + Math.min(7, hiddenSurprises.length * 2) + (avgRarity > 204 ? 2 : 0))),
  );

  const label =
    score >= 95 ? pick('天作之合 · 极易爆隐藏惊喜', 'Match Made in Heaven · High Hidden-Gene Chance') :
    score >= 90 ? pick('默契绝配 · 颜值潜力拉满', 'Purrfect Pair · High Trait Potential') :
    pick('甜度在线 · 静待可爱新宝宝', 'Sweet Match · Cute Kitten Ahead');

  return {
    score,
    label,
    domHighlights: domHighlights.slice(0, 4),
    hiddenSurprises: hiddenSurprises.slice(0, 3),
  };
}

/** 一键「缘分推荐」：从可用小猫中找出缘分契合度 + 稀有隐性潜力最高的一对 */
export function recommendPair(cats) {
  if (!cats || cats.length < 2) return null;
  let best = null;
  let bestScore = -1;
  const pool = cats.slice(0, 24);
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const f = breedForecast(pool[i].dna, pool[j].dna);
      const s = f.score * 10 + f.hiddenSurprises.length * 15 + f.domHighlights.length * 6;
      if (s > bestScore) {
        bestScore = s;
        best = [pool[i], pool[j]];
      }
    }
  }
  return best;
}

/** 破壳奇迹检测：判断宝宝是否触发「隐性返祖（隐藏款觉醒）」或「1/256 基因变异」 */
export function detectBirthMiracles(childDna, dnaA, dnaB) {
  if (!childDna || !dnaA || !dnaB) return { awakenings: [], mutations: [] };
  const awakenings = [];
  const mutations = [];
  for (let i = 0; i < LOCI.length; i++) {
    const locus = LOCI[i];
    const cDom = expressedAllele(i, childDna[i]);
    const aDom = expressedAllele(i, dnaA[i]);
    const aRawDom = dnaA[i] >> 4;
    const aRec = dnaA[i] & 0x0f;
    const bDom = expressedAllele(i, dnaB[i]);
    const bRawDom = dnaB[i] >> 4;
    const bRec = dnaB[i] & 0x0f;
    if (cDom === aDom || cDom === bDom) continue;
    const w = weightOf(locus, cDom);
    if (locus.v[cDom] === '无') continue;
    const val = alleleLabel(locus, cDom);
    const lName = locusLabel(locus);
    if (cDom === aRec || cDom === bRec || cDom === aRawDom || cDom === bRawDom) {
      if (w <= 5) awakenings.push({ zh: lName, label: lName, val, tier: tierOf(w), weight: w });
    } else {
      mutations.push({ zh: lName, label: lName, val, tier: tierOf(w), weight: w });
    }
  }
  awakenings.sort((a, b) => a.weight - b.weight);
  mutations.sort((a, b) => a.weight - b.weight);
  return { awakenings: awakenings.slice(0, 3), mutations: mutations.slice(0, 2) };
}

/* ------------------------------- 颜值色系归类（猫舍 & 集市筛选） ------------------------------- */

export const COLOR_GROUPS = [
  { id: 'all', label: '全部色系', labelEn: 'All Colors' },
  { id: 'cream', label: '奶油暖橘', labelEn: 'Cream & Ginger', coats: [0, 1, 4, 5, 11, 13, 15] },
  { id: 'berry', label: '樱粉珊瑚', labelEn: 'Sakura & Coral', coats: [9, 10] },
  { id: 'dream', label: '蓝紫梦境', labelEn: 'Blue & Lavender', coats: [6, 7] },
  { id: 'mint', label: '薄荷青碧', labelEn: 'Mint & Jade', coats: [8, 12] },
  { id: 'night', label: '玄墨星夜', labelEn: 'Midnight & Ink', coats: [2, 3, 14] },
];

export function matchColorGroup(dna, groupId) {
  if (!groupId || groupId === 'all') return true;
  const g = COLOR_GROUPS.find((x) => x.id === groupId);
  if (!g?.coats) return true;
  const coat = dna[1] >> 4;
  return g.coats.includes(coat);
}

/* ------------------------------- 暖暖图鉴 & 审美主题羁绊 & 窗台/相框皮肤 ------------------------------- */

export const ALBUM_AXES = [
  { key: 'coat', locusIdx: 1, zh: '毛色图鉴', en: 'Coats', icon: 'i-palette' },
  { key: 'eyeShape', locusIdx: 5, zh: '眼型图鉴', en: 'Eye Shapes', icon: 'i-sparkle' },
  { key: 'headwear', locusIdx: 15, zh: '头饰图鉴', en: 'Headwear', icon: 'i-ribbon' },
  { key: 'wings', locusIdx: 18, zh: '羽翼图鉴', en: 'Wings', icon: 'i-feather' },
  { key: 'halo', locusIdx: 19, zh: '光环图鉴', en: 'Halos', icon: 'i-sun' },
  { key: 'bg', locusIdx: 20, zh: '绘本背景', en: 'Backdrops', icon: 'i-frame' },
];

export const WINDOW_THEMES = [
  { id: 'default', name: '暖阳原木窗', nameEn: 'Sunlit Oak Window', desc: '默认解锁 · 治愈奶油木纹', descEn: 'Unlocked by default · Cozy cream woodgrain', bondId: null },
  { id: 'dessert', name: '法式甜品屋', nameEn: 'Patisserie Window', desc: '解锁「甜品系猫舍」羁绊获得', descEn: 'Unlock via "Patisserie Cattery" bond', bondId: 'dessert' },
  { id: 'sakura', name: '落樱茶室窗', nameEn: 'Sakura Tearoom', desc: '解锁「粉色少女心」羁绊获得', descEn: 'Unlock via "Blossom Dream" bond', bondId: 'sakura' },
  { id: 'starlight', name: '星月魔法阁', nameEn: 'Starlight Attic', desc: '解锁「星月魔法夜」羁绊获得', descEn: 'Unlock via "Starlight Magic" bond', bondId: 'starlight' },
  { id: 'forest', name: '森系玻璃花房', nameEn: 'Forest Conservatory', desc: '解锁「森系小精灵」羁绊获得', descEn: 'Unlock via "Woodland Sprite" bond', bondId: 'forest' },
];

export const CARD_FRAMES = [
  { id: 'polaroid', name: '经典拍立得', nameEn: 'Classic Polaroid', desc: '默认解锁', descEn: 'Unlocked by default', bondId: null },
  { id: 'cream', name: '奶油手账本', nameEn: 'Cream Scrapbook', desc: '默认解锁', descEn: 'Unlocked by default', bondId: null },
  { id: 'ribbon', name: '草莓丝带卡', nameEn: 'Berry Ribbon', desc: '解锁任意 1 项羁绊获得', descEn: 'Unlock any 1 bond', bondId: 'any1' },
  { id: 'starlight', name: '星月鎏金卡', nameEn: 'Gilded Starlight', desc: '解锁任意 2 项羁绊获得', descEn: 'Unlock any 2 bonds', bondId: 'any2' },
];

export const THEME_BONDS = [
  {
    id: 'dessert',
    name: '法式甜品屋', nameEn: 'Patisserie Cattery',
    reward: '解锁窗台「法式甜品屋」', rewardEn: 'Unlocks "Patisserie Window"',
    desc: '点亮 3 种甜品暖色毛（奶油/橘虎/巧克力/焦糖/雪白）', descEn: 'Collect 3 warm dessert coats (Cream/Ginger/Chocolate/Caramel/Snow)',
    check: (album) => {
      const s = new Set(album.coat || []);
      const hit = [0, 1, 5, 13, 15].filter((i) => s.has(i)).length;
      return { cur: hit, target: 3, done: hit >= 3 };
    },
  },
  {
    id: 'sakura',
    name: '粉色少女心', nameEn: 'Blossom Dream',
    reward: '解锁窗台「落樱茶室窗」', rewardEn: 'Unlocks "Sakura Tearoom"',
    desc: '点亮樱粉/珊瑚毛色、蝴蝶结/花环头饰或樱花背景任意 2 项', descEn: 'Collect any 2: Sakura/Coral coat, Bow/Wreath headwear, or Sakura backdrop',
    check: (album) => {
      let hit = 0;
      if ((album.coat || []).some((i) => i === 9 || i === 10)) hit++;
      if ((album.headwear || []).some((i) => i === 1 || i === 4 || i === 9)) hit++;
      if ((album.bg || []).includes(1)) hit++;
      return { cur: hit, target: 2, done: hit >= 2 };
    },
  },
  {
    id: 'starlight',
    name: '星月魔法夜', nameEn: 'Starlight Magic',
    reward: '解锁窗台「星月魔法阁」', rewardEn: 'Unlocks "Starlight Attic"',
    desc: '点亮任意 2 种翅膀或光环（不含“无”）', descEn: 'Collect any 2 Wings or Halos (excluding None)',
    check: (album) => {
      const w = (album.wings || []).filter((i) => i > 0).length;
      const h = (album.halo || []).filter((i) => i > 0).length;
      const cur = Math.min(2, w + h);
      return { cur, target: 2, done: cur >= 2 };
    },
  },
  {
    id: 'forest',
    name: '森系小精灵', nameEn: 'Woodland Sprite',
    reward: '解锁窗台「森系玻璃花房」', rewardEn: 'Unlocks "Forest Conservatory"',
    desc: '点亮薄荷/青碧毛色或森林/薄荷/晴空背景累计 2 项', descEn: 'Collect 2 of Mint/Jade coat or Forest/Mint/Clear Sky backdrop',
    check: (album) => {
      let hit = 0;
      if ((album.coat || []).some((i) => i === 8 || i === 12)) hit++;
      hit += (album.bg || []).filter((i) => i === 0 || i === 3 || i === 7).length;
      return { cur: Math.min(2, hit), target: 2, done: hit >= 2 };
    },
  },
  {
    id: 'family',
    name: '三代同堂', nameEn: 'Three Generations',
    reward: '解锁「大家族荣誉邮戳」', rewardEn: 'Unlocks "Big Family Honor Stamp"',
    desc: '繁育出至少一只第 2 代小猫', descEn: 'Breed at least one Gen 2 kitten',
    check: (_album, cats = []) => {
      const maxGen = cats.reduce((m, c) => Math.max(m, c.generation || 0), 0);
      return { cur: Math.min(2, maxGen), target: 2, done: maxGen >= 2 };
    },
  },
  {
    id: 'collector',
    name: '手账收藏家', nameEn: 'Album Collector',
    reward: '解锁全部拍立得相框', rewardEn: 'Unlocks all Polaroid card frames',
    desc: '图鉴累计点亮 18 枚邮戳', descEn: 'Collect 18 total Album stamps',
    check: (album) => {
      const total = ALBUM_AXES.reduce((sum, ax) => sum + ((album[ax.key] || []).length), 0);
      return { cur: Math.min(18, total), target: 18, done: total >= 18 };
    },
  },
];

export function evaluateBonds(album, cats = []) {
  const list = THEME_BONDS.map((b) => ({
    ...b,
    name: isEn() ? b.nameEn : b.name,
    reward: isEn() ? b.rewardEn : b.reward,
    desc: isEn() ? b.descEn : b.desc,
    ...b.check(album || {}, cats),
  }));
  const doneIds = new Set(list.filter((b) => b.done).map((b) => b.id));
  const doneCount = doneIds.size;
  const unlockedWindowThemes = WINDOW_THEMES.filter((t) => !t.bondId || doneIds.has(t.bondId)).map((t) => t.id);
  const unlockedCardFrames = CARD_FRAMES.filter((f) => {
    if (!f.bondId) return true;
    if (f.bondId === 'any1') return doneCount >= 1 || doneIds.has('collector');
    if (f.bondId === 'any2') return doneCount >= 2 || doneIds.has('collector');
    return doneIds.has(f.bondId);
  }).map((f) => f.id);
  const totalStamps = ALBUM_AXES.reduce((sum, ax) => sum + ((album?.[ax.key] || []).length), 0);
  const maxStamps = ALBUM_AXES.length * 16;
  return { list, doneIds, doneCount, unlockedWindowThemes, unlockedCardFrames, totalStamps, maxStamps };
}

/* ------------------------------- 亲密度、小金库圆润标签、手账日记与环游目的地 ------------------------------- */

export const CARE_THRESHOLDS = [0, 20, 50, 95, 160, 250, 380, 550, 780, 1080];
export const CARE_TITLES = [
  '初次见面', '有点眼熟', '喜欢贴贴', '心有灵犀', '掌心小甜心',
  '离不开你', '灵魂伴侣', '偏爱偏心', '双向奔赴', '一生挚爱',
];
export const CARE_TITLES_EN = [
  'First Met', 'Familiar', 'Cuddle Fan', 'In Sync', 'Palm Sweetheart',
  'Inseparable', 'Soulmate', 'Favorite', 'Mutual Love', 'Lifelong Bond',
];

export function careProgress(care) {
  const xp = care?.xp || 0;
  const lv = care?.level || 1;
  const curMin = CARE_THRESHOLDS[Math.min(lv - 1, CARE_THRESHOLDS.length - 1)] || 0;
  const nextMax = CARE_THRESHOLDS[Math.min(lv, CARE_THRESHOLDS.length - 1)] || curMin + 200;
  const pct = lv >= CARE_THRESHOLDS.length ? 100 : Math.min(100, Math.round(((xp - curMin) / Math.max(1, nextMax - curMin)) * 100));
  const titles = isEn() ? CARE_TITLES_EN : CARE_TITLES;
  return {
    lv,
    xp,
    title: titles[Math.min(lv - 1, titles.length - 1)],
    pct,
    nextLeft: Math.max(0, nextMax - xp),
  };
}

/** 根据 CatCell 的 capacity（保底留念值）展示可爱的“小金库/圆润度”标签（基础押金 40💎，加餐阈值 50 / 80 / 150💎） */
export function chubbyTagOf(capacityShannon) {
  const d = Number(capacityShannon || 0n) / (10 * 1e8);
  if (d >= 150) return { label: pick('富贵招财猫', 'Fortune Kitty'), cls: 'gold' };
  if (d >= 80) return { label: pick('圆润小金库', 'Chubby Bank'), cls: 'coral' };
  if (d >= 50) return { label: pick('软糯小团子', 'Squishy Loaf'), cls: 'sage' };
  return { label: pick('轻盈小可爱', 'Light & Spry'), cls: 'soft' };
}

/* generateDiaryEntry 已移至 web/diary.js 并从顶部 re-export */

/** 毕业环游随身行李 */
export const TRAVEL_LUGGAGE = [
  { id: 'camera', label: '复古胶片机', labelEn: 'Vintage Film Camera', desc: '沿途拍下云朵与海风寄给你', descEn: 'Captures clouds & sea breeze along the way' },
  { id: 'scarf', label: '格子小围巾', labelEn: 'Plaid Scarf', desc: '起风时也能暖烘烘地散步', descEn: 'Keeps cozy on breezy evening walks' },
  { id: 'hat', label: '草编遮阳帽', labelEn: 'Straw Sunhat', desc: '适合在晴朗花田里打盹', descEn: 'Made for napping in sunny flower fields' },
  { id: 'journal', label: '绘本手账本', labelEn: 'Travel Sketchbook', desc: '把每一站的新朋友都画下来', descEn: 'Sketches every new friend met on the road' },
];

/** 毕业环游世界（支持持续寄回第 1 / 2 / 3 封远方来信） */
export const TRAVEL_DESTINATIONS = [
  {
    dest: '南法薰衣草猫岛',
    destEn: 'Lavender Kitty Isle',
    quote: '这里每天都是晴天，我在紫色花田里打了个滚，把阳光打包寄给你。',
    quoteEn: 'Every day is sunny here! I rolled in the purple fields and mailed you a box of sunshine.',
    followUps: [
      { afterDays: 1, dest: '普罗旺斯石阶咖啡馆', destEn: 'Provence Stone Cafe', quote: '今天趴在露天藤椅上听手风琴，老板娘请我喝了温牛奶，突然好想你手心的温度。', quoteEn: 'Lounged on a wicker chair listening to accordion music—the owner gave me warm milk, and I missed your warm hands.' },
      { afterDays: 3, dest: '蔚蓝海岸风车岬', destEn: 'Azure Windmill Cape', quote: '海风把我的胡须吹得乱糟糟的，但我学会了看日落。无论走多远，你都是我最暖的家。', quoteEn: 'The sea breeze ruffled my whiskers, but I watched the sunset. No matter how far I roam, you’re always home.' },
    ],
  },
  {
    dest: '海风奶油灯塔镇',
    destEn: 'Cream Lighthouse Town',
    quote: '海鸥请我吃了小鱼干，听着浪声呼噜睡午觉超舒服，愿你今天也睡个好觉。',
    quoteEn: 'The seagulls shared dried fish with me! Napping to ocean waves is bliss—hope you sleep well too.',
    followUps: [
      { afterDays: 1, dest: '白石堤防小邮局', destEn: 'White Pier Post Office', quote: '挑了一枚贝壳邮票贴在信封上，寄给正在努力生活的你，记得多喝温水呀。', quoteEn: 'Picked a seashell stamp for this letter to hardworking you—remember to drink warm water!' },
      { afterDays: 3, dest: '日落帆船湾', destEn: 'Sunset Sailboat Bay', quote: '晚霞把海面染成了焦糖拿铁的颜色，我对着月亮悄悄许愿：希望你天天轻松开心。', quoteEn: 'Sunset turned the sea into caramel latte. I wished upon the moon for your happiness every day.' },
    ],
  },
  {
    dest: '镰仓落樱小火车',
    destEn: 'Sakura Coastal Train',
    quote: '花瓣落在我鼻尖上了！认识你是我最暖的回忆，要一直照顾好自己哦。',
    quoteEn: 'A petal landed right on my nose! Meeting you is my warmest memory—take good care of yourself.',
    followUps: [
      { afterDays: 1, dest: '江之电临海站台', destEn: 'Seaside Tram Platform', quote: '坐在木头长椅上看绿皮电车叮当驶过，风里全是淡淡的樱花和海盐味。', quoteEn: 'Sat on a wooden bench watching green trams chime past—the breeze smells of sakura and sea salt.' },
      { afterDays: 3, dest: '古民家抹茶庭院', destEn: 'Matcha Courtyard', quote: '午后下了场很轻的太阳雨，我在檐廊下听雨滴答，像极了以前在你窗台打盹的下午。', quoteEn: 'A gentle sunshower fell this afternoon—listening under the eaves felt just like napping on your windowsill.' },
    ],
  },
  {
    dest: '极光温泉猫咪村',
    destEn: 'Aurora Onsen Village',
    quote: '泡着暖暖的温泉看星空，把留念旅费留在小屋陪你，今晚也请安心放松。',
    quoteEn: 'Soaking in warm springs under the stars—left my keepsake diamonds at home with you. Rest easy tonight!',
    followUps: [
      { afterDays: 1, dest: '松木壁炉小木屋', destEn: 'Pine Hearth Cabin', quote: '外面飘着细雪，屋里烤着橘子和热可可，我把暖意折进信纸里寄回给你。', quoteEn: 'Snow drifts outside while oranges and cocoa warm by the hearth—folding all this coziness into my letter.' },
      { afterDays: 3, dest: '星河雪原观景台', destEn: 'Starry Snow Overlook', quote: '昨晚看见了淡绿色的极光！我对着天空轻轻喵了一声，替你把烦恼都吹散啦。', quoteEn: 'Saw emerald auroras last night! I meowed softly at the sky to blow all your worries away.' },
    ],
  },
  {
    dest: '抹茶松果森林驿站',
    destEn: 'Matcha Pine Station',
    quote: '交了好多毛茸茸的新朋友，每天都在阳光草坪晒肚皮，过得自在极啦。',
    quoteEn: 'Made lots of fluffy new friends and sunbathe on the meadow daily—living the dream!',
    followUps: [
      { afterDays: 1, dest: '苔藓溪流木桥', destEn: 'Mossy Creek Bridge', quote: '跟着小松鼠捡了一颗圆滚滚的橡果，晒干后打算一直当作你的护身符。', quoteEn: 'Followed a squirrel to find a round little acorn—drying it to keep as a lucky charm for you.' },
      { afterDays: 3, dest: '林间玻璃温室', destEn: 'Woodland Glasshouse', quote: '玻璃顶落满了斑驳树影，我蜷在薰衣草垫子上写这封信，愿你此刻心里也亮堂堂的。', quoteEn: 'Dappled leaves dance on the glass roof as I write on a lavender cushion—wishing your heart is bright too.' },
    ],
  },
];

export function pickTravelDestination(dna) {
  const idx = ((dna?.[0] ?? 0) + (dna?.[2] ?? 0)) % TRAVEL_DESTINATIONS.length;
  const raw = TRAVEL_DESTINATIONS[idx];
  if (!isEn()) return raw;
  return {
    ...raw,
    dest: raw.destEn,
    quote: raw.quoteEn,
    followUps: (raw.followUps || []).map((f) => ({ ...f, dest: f.destEn, quote: f.quoteEn })),
  };
}

/* ------------------------------- 定制下午茶礼遇（替代硬核加餐） ------------------------------- */

export const AFTERNOON_TEA_TREATS = [
  { id: 'souffle', diamonds: 10, name: '草莓云朵舒芙蕾', nameEn: 'Berry Cloud Souffle', note: '轻盈蓬松的一小口甜意', noteEn: 'A light, fluffy bite of sweetness' },
  { id: 'latte_cake', diamonds: 20, name: '焦糖海盐千层', nameEn: 'Salted Caramel Crepe', note: '午后咖啡馆的人气甜点', noteEn: 'An afternoon cafe favorite' },
  { id: 'salmon_tart', diamonds: 50, name: '皇家三文鱼塔', nameEn: 'Royal Salmon Tart', note: '满载宠爱的精致主厨餐', noteEn: 'Chef’s special filled with affection' },
  { id: 'starlight_box', diamonds: 100, name: '星月私房茶点盒', nameEn: 'Starlight Tea Box', note: '顶级私藏礼遇，珍贵留念', noteEn: 'Reserve luxury treat & keepsake' },
];

export const LISTING_NOTE_PRESETS = [
  '软糯不挑食',
  '爱晒太阳',
  '稀有小基因',
  '乖巧爱贴贴',
];
export const LISTING_NOTE_PRESETS_EN = [
  'Sweet & easygoing',
  'Sunbath lover',
  'Rare hidden gene',
  'Extra cuddly',
];

/* ------------------------------- 今日心情树洞（5 心情 × 16 性格 = 80 句专属安抚） ------------------------------- */

export const MOOD_OPTIONS = [
  { id: 'bright', label: '元气满满', labelEn: 'Energized', sub: '今天状态不错', subEn: 'Feeling great today', tone: 'coral', icon: 'i-sun' },
  { id: 'tired', label: '有点小累', labelEn: 'A Bit Tired', sub: '想卸下疲惫', subEn: 'Need to unwind', tone: 'honey', icon: 'i-cloud' },
  { id: 'drift', label: '想发会儿呆', labelEn: 'Daydreaming', sub: '安静放空一下', subEn: 'Quietly zoning out', tone: 'sage', icon: 'i-leaf' },
  { id: 'hug', label: '委屈想抱抱', labelEn: 'Need a Hug', sub: '需要一点偏爱', subEn: 'Craving some comfort', tone: 'berry', icon: 'i-heart' },
  { id: 'calm', label: '平静安稳', labelEn: 'Peaceful', sub: '温柔的小确幸', subEn: 'Gentle contentment', tone: 'iris', icon: 'i-moon' },
];

const MOOD_REPLIES = [
  // 0 温顺
  {
    bright: '看见你眉眼弯弯的，我也在窗台上跟着开心起来啦，今天的好运气都分你一半。',
    tired: '辛苦了一整天，快把鞋子踢掉吧。我把最暖和的背靠在你手边，什么都不用想。',
    drift: '那就一起看窗外的云慢慢飘吧，不用说话，光是在同一间屋子里就很好。',
    hug: '过来抱抱，把委屈都悄悄说给我听吧，我永远站在你这边，绝不讲大道理。',
    calm: '这样风平浪静的日子最珍贵啦，泡杯热茶，我窝在你旁边听你呼吸。',
  },
  // 1 好奇
  {
    bright: '哇，你今天身上有闪闪发光的气息！快告诉我发生了什么好玩的新鲜事？',
    tired: '累的时候大脑需要换个频道！看我给你表演一个追光斑翻跟头，笑一下嘛。',
    drift: '发呆的时候最容易发现奇妙小细节啦，比如我刚刚数清楚了窗台有几粒光尘。',
    hug: '谁让你不开心了？我这就竖起雷达帮你把坏情绪全部赶出门外！',
    calm: '平平静静的日子里藏着好多温柔彩蛋，我们慢慢把今天过完吧。',
  },
  // 2 傲娇
  {
    bright: '哼，今天心情不错嘛。既然你这么开心，本喵就大方允许你多摸两下耳朵。',
    tired: '怎么又把自己累成这样……真是拿你没办法，过来靠会儿吧，只准靠这一次哦。',
    drift: '不准一个人呆呆地坐着不理我！要发呆也得把下巴垫在我旁边一起发。',
    hug: '谁惹你委屈了？说出来我帮你挠他！别皱眉了，本喵的肚皮今天免费借你埋一下。',
    calm: '嗯，难得看你这么松弛。就这样安安静静待在我视线里，挺好的。',
  },
  // 3 慵懒
  {
    bright: '开心的时候最适合加一份午后甜点，然后像我一样舒服地摊成一块小猫饼。',
    tired: '别硬撑啦，人类每天工作太辛苦了。今晚提前钻进被窝，我用呼噜声哄你入睡。',
    drift: '发呆可是我的专业领域！来，跟着我慢慢眨眼、打个哈欠，把时间调成 0.5 倍速。',
    hug: '受委屈就先睡一觉吧，把不开心全留给今天，醒来的时候我还在枕头边等你。',
    calm: '不急不赶、暖暖和和的，这才是生活本来该有的样子呀。',
  },
  // 4 活泼
  {
    bright: '耶！我也感觉到你的好心情啦，真想绕着猫舍跑三圈替你庆祝一下！',
    tired: '辛苦啦辛苦啦！我把攒了一整天的元气全部传给你，充电 100% 准备完毕！',
    drift: '那我先乖乖收起逗猫棒，安静陪你发五分钟呆，等你回过神我们再玩。',
    hug: '抱紧你！坏情绪只是路过的小乌云，让我用毛茸茸的小脑袋把它们统统顶走！',
    calm: '安稳的一天也很棒呀，平淡日子里能天天见到你就是我最开心的事。',
  },
  // 5 高冷
  {
    bright: '难得见你笑得这么轻松，看来今天的世界对你还算有礼貌。',
    tired: '别总把所有事都扛在自己肩上。坐下来歇十分钟，世界不会因为你停一下就乱套。',
    drift: '安静是一种很体面的奢侈，你尽管放空，我替你守着窗台的宁静。',
    hug: '外面的喧闹不值得你耗费心力。回屋吧，这里只需要你做最舒服的自己。',
    calm: '清茶、晚风、恰到好处的安静，今晚的氛围无可挑剔。',
  },
  // 6 黏人
  {
    bright: '你开心我就超级超级开心！快把手伸过来，我想贴着你的掌心蹭一万下。',
    tired: '好心疼你呀……今晚别看手机工作消息了，只看我好不好？我一直黏着你。',
    drift: '你发呆的时候，我就偷偷趴在你袖口边打盹，这样醒来第一眼就能看见你。',
    hug: '贴贴贴贴！不管外面怎么对你，在这间小屋里你永远是被第一顺位偏爱的人。',
    calm: '只要你在我身边，哪怕什么都不做，我也觉得今天圆满极了。',
  },
  // 7 贪吃
  {
    bright: '好心情必须配一顿好吃的！今晚奖励自己一杯喜欢的饮品吧，我替你批准啦。',
    tired: '累了肯定是血糖低了！快去吃点热乎乎、香喷喷的，剩下的明天再说。',
    drift: '放空的时候最适合咬一口松软的小点心，让嘴巴和心一起慢慢融化。',
    hug: '抱抱你，有什么过不去的坎是一顿美味安慰不了的呢？我分你半条小鱼干。',
    calm: '三餐安稳、屋里暖和、小肚子微饱，这就是人间最踏实的幸福啦。',
  },
  // 8 胆小
  {
    bright: '看到你笑起来，我耳朵都放心竖起来啦，今天一定是温柔的一天。',
    tired: '如果外面太吵太累，就躲进我们的小屋里吧，这里很安全，没人会催你。',
    drift: '轻轻地呼吸、慢慢地发呆，我小小一只缩在你旁边，陪你安静待着。',
    hug: '呜，别难过呀……我虽然胆子很小，但为了安慰你，我会勇敢贴过来抱紧你的。',
    calm: '窗外安静，屋里暖暖的，你也在身边，我心里特别踏实。',
  },
  // 9 勇敢
  {
    bright: '状态满格！我就知道你无论面对什么都能漂漂亮亮地搞定。',
    tired: '你今天已经战斗得很出色啦，现在由本骑士接管站岗，请安心去休息吧！',
    drift: '哪怕最厉害的大人也需要中场休息，放心放空，猫舍有我守着。',
    hug: '别怕也别委屈，你已经做得足够好了。把眼泪擦干，明天我们继续堂堂正正闪耀。',
    calm: '一切井井有条、心里稳稳当当，这样平静的力量其实最迷人。',
  },
  // 10 狡黠
  {
    bright: '看你嘴角藏不住的笑意，今天是不是有什么好消息呀？快说给我听听。',
    tired: '悄悄教你一招：今晚果断推掉没必要的消耗，早点躺平吸猫，最划算啦。',
    drift: '假装认真思考人生，其实在偷偷放空——这招我也常在窗台用，超管用。',
    hug: '谁让你受委屈了，记在小本本上！今晚先把委屈丢一边，让我逗你笑出声。',
    calm: '波澜不惊、一切尽在掌握，这种优雅从容的感觉很配你呢。',
  },
  // 11 呆萌
  {
    bright: '诶嘿，虽然不太懂发生了什么，但看见你眼睛亮晶晶的，我也跟着摇尾巴！',
    tired: '大脑已经冒烟的话就立刻关机吧！像我一样脑袋空空，只留下“呼噜呼噜”就好。',
    drift: '我也正在加载中……正好我们可以比赛谁先放空成一朵小云彩。',
    hug: '唔，摸摸你的头（笨拙地举起猫爪），不难过啦，把我的好运气全部塞进你口袋。',
    calm: '平平安安、软软糯糯，今天又是值得画一颗小星星的好日子。',
  },
  // 12 优雅
  {
    bright: '明媚的心情是最好的配饰，今天的你一定比午后阳光还要动人。',
    tired: '卸下精致铠甲也没关系，点一盏暖灯、听会儿轻雨，让疲惫像茶烟一样散去。',
    drift: '留白是一幅画最美的地方，允许自己偶尔什么也不做，本身就很优雅。',
    hug: '温柔的人总是容易替别人考虑太多，今晚请把所有体贴都留给自己吧。',
    calm: '细水长流的安稳最滋养人心，愿你的每一天都如手冲咖啡般温润从容。',
  },
  // 13 暴躁
  {
    bright: '哼，这还差不多！就该每天都这么神采飞扬，谁也别想扫你的兴。',
    tired: '又是哪个不长眼的工作折腾你？快关电脑！今晚谁也别想打扰你休息。',
    drift: '想发呆就理直气壮地发呆，谁催你我冲谁哈气！安心歇着。',
    hug: '气死我了，怎么能让你受委屈！过来顺两下毛消消气，你可是我罩着的人。',
    calm: '难得风平浪静没烦心事，我也懒得炸毛啦，陪你安安静静吹吹风。',
  },
  // 14 神秘
  {
    bright: '星图告诉我，你今天的这份轻盈感，还会牵引来更多意料之外的小确幸。',
    tired: '疲惫是宇宙提醒你该收回能量的信号，今晚把心门轻轻合上，好好睡一觉。',
    drift: '在放空的缝隙里，灵感和温柔正悄悄向你靠近，顺其自然就好。',
    hug: '所有让你难过的小插曲，放在长长的人生里都只是一粒微尘，月光会替你抚平。',
    calm: '内心澄澈平静的时候，连窗外的风铃都在替你唱安宁的歌。',
  },
  // 15 佛系
  {
    bright: '顺风顺水、满心欢喜，好好享受当下的每一秒晴朗吧。',
    tired: '天大的事，明天太阳照常升起；今晚唯一正经事就是吸口猫、洗热水澡、早点睡。',
    drift: '不卷不赶，发会儿呆也是正经事。吸气、呼气，把紧绷的肩膀放下来。',
    hug: '允许一切发生，也允许自己偶尔脆弱。委屈不必硬咽，在我这里可以放心软下来。',
    calm: '无事挂心头，便是人间好时节。今晚的茶很暖，你也很安稳。',
  },
];

const MOOD_REPLIES_EN = [
  // 0 Gentle
  {
    bright: 'Seeing your eyes crinkle with a smile makes me happy on the windowsill too—sharing half my luck with you today!',
    tired: 'Long day, huh? Kick off your shoes and lean against my warm fur—no need to think about anything.',
    drift: 'Let’s watch the clouds drift by together. No words needed—just sharing the same cozy room is enough.',
    hug: 'Come here for a big hug. Whisper everything that upset you—I’m always on your side, no lectures.',
    calm: 'Quiet, peaceful days like this are the sweetest. Steep some warm tea while I curl up beside you.',
  },
  // 1 Curious
  {
    bright: 'Ooh, you’re practically sparkling today! Tell me—what fun new thing happened?!',
    tired: 'Tired brains need a channel switch! Watch me do a somersault chasing a sunbeam—smile for me?',
    drift: 'Daydreaming is when you spot the coolest tiny details—like how I just counted every dust mote on the sill.',
    hug: 'Who made you upset?! Point them out and my radar will chase all those bad vibes right out the door!',
    calm: 'Quiet days hide so many sweet little Easter eggs. Let’s unwrap today nice and slow.',
  },
  // 2 Tsundere
  {
    bright: 'Hmph, someone’s in a good mood. Since you’re smiling, I’ll generously allow two extra ear rubs.',
    tired: 'How did you let yourself get this worn out again… fine, come lean on me. Just this once, okay?',
    drift: 'Hey, don’t zone out alone and ignore me! If you’re daydreaming, rest your chin next to me.',
    hug: 'Who dared make you sad?! Tell me and I’ll scratch ’em! Stop frowning—my belly is free for burying your face today.',
    calm: 'Hmm, rare to see you this relaxed. Sitting quietly where I can see you is… pretty nice.',
  },
  // 3 Lazy
  {
    bright: 'Happy days call for an extra afternoon treat, followed by melting into a loaf just like me.',
    tired: 'Stop pushing so hard—humans work way too much. Hop into bed early tonight and let my purrs lull you to sleep.',
    drift: 'Daydreaming is my specialty! Follow me: slow blink, big yawn, set life to 0.5x speed.',
    hug: 'If today was unfair, sleep it off. Leave the bad stuff in yesterday—I’ll still be on your pillow tomorrow.',
    calm: 'No rush, no hurry, just warm and cozy. This is how life is meant to feel.',
  },
  // 4 Playful
  {
    bright: 'Yay! I can feel your good mood too—I want to zoom three laps around the cattery to celebrate!',
    tired: 'You worked so hard! Sending you 100% of the energy I saved up all day—recharge complete!',
    drift: 'Okay, I’ll put the feather wand away and quietly space out with you for five minutes until you’re back!',
    hug: 'Big squeeze! Bad moods are just passing rainclouds—let my fluffy head boop them all away!',
    calm: 'Steady, peaceful days are awesome too. Seeing you every day is already my favorite thing!',
  },
  // 5 Aloof
  {
    bright: 'Nice to see you smiling so effortlessly—looks like the world treated you kindly today.',
    tired: 'Stop carrying everything on your own shoulders. Sit down for ten minutes; the world won’t fall apart.',
    drift: 'Silence is an underrated luxury. Zone out all you want—I’ll guard the quiet by the window.',
    hug: 'The noise out there isn’t worth your energy. Come inside—here, you only have to be yourself.',
    calm: 'Warm tea, evening breeze, just enough quiet. Tonight’s atmosphere is impeccable.',
  },
  // 6 Clingy
  {
    bright: 'When you’re happy I’m super-duper happy! Reach out your hand—I want ten thousand palm nuzzles!',
    tired: 'Poor thing… no work texts tonight, okay? Just look at me. I’ll stick right beside you.',
    drift: 'While you daydream, I’ll nap right on your sleeve so I’m the first thing you see when you snap back.',
    hug: 'Cuddle cuddle! No matter what happens outside, in this little house you’re always #1.',
    calm: 'As long as you’re right here, doing nothing at all feels completely perfect.',
  },
  // 7 Foodie
  {
    bright: 'A great mood deserves a yummy reward! Grab your favorite drink tonight—I officially approve.',
    tired: 'Tired means low blood sugar! Go eat something warm and delicious; tomorrow can wait.',
    drift: 'Daydreaming pairs best with a soft little pastry—let both your mouth and heart melt slowly.',
    hug: 'Big hug! Is there any trouble a tasty meal can’t soften? Here, I’ll share half my dried fish.',
    calm: 'Warm meals, a cozy room, a gently full tummy—that’s the realest happiness there is.',
  },
  // 8 Shy
  {
    bright: 'Seeing you smile makes my ears perk right up—today is definitely a gentle day.',
    tired: 'If the outside world is too loud, hide in our little cattery. It’s safe here, and nobody will rush you.',
    drift: 'Soft breaths, slow daydreams… I’ll curl up tiny right beside you in the quiet.',
    hug: 'Mew, please don’t be sad… I’m usually shy, but to cheer you up I’ll bravely scoot right in for a hug.',
    calm: 'Quiet outside, warm inside, and you right here—my heart feels so safe.',
  },
  // 9 Brave
  {
    bright: 'Full power! I knew you’d handle whatever came your way in style.',
    tired: 'You fought hard today! Sir Kitty is taking over guard duty now—go get some rest!',
    drift: 'Even the strongest grown-ups need halftime breaks. Zone out freely—I’ve got the cattery covered.',
    hug: 'Don’t be scared or discouraged—you did more than enough. Wipe those tears; tomorrow we shine again.',
    calm: 'Everything in its place, heart steady and calm. That quiet strength suits you best.',
  },
  // 10 Clever
  {
    bright: 'Can’t hide that grin—spill it! What good news did you get today?',
    tired: 'Secret pro tip: cancel anything unnecessary tonight, flop down, and pet a cat. Best ROI ever.',
    drift: 'Pretending to ponder life while actually spacing out—I use that trick on the windowsill all the time.',
    hug: 'Put whoever upset you on my naughty list! Forget them tonight and let me make you laugh.',
    calm: 'Unruffled and effortlessly in control—that graceful calm really fits you.',
  },
  // 11 Derpy
  {
    bright: 'Hehe, not sure what happened, but seeing your eyes sparkle makes my tail wag too!',
    tired: 'Brain overheating? Shut it down immediately! Leave only "purr purr" running, just like me.',
    drift: 'I’m buffering too… wanna race to see who turns into a fluffy cloud first?',
    hug: 'Mrr, pat-pat on your head (clumsily raises paw). Don’t be sad—stuffing all my luck into your pocket!',
    calm: 'Safe, squishy, and peaceful—another day worthy of a gold star sticker.',
  },
  // 12 Graceful
  {
    bright: 'A radiant mood is the finest accessory—you’re shining brighter than the afternoon sun.',
    tired: 'Take off your armor for the evening. Light a warm lamp, listen to soft rain, and let fatigue drift away like tea steam.',
    drift: 'Negative space makes a painting whole. Allowing yourself to do nothing is its own kind of elegance.',
    hug: 'Gentle souls always carry too much for others. Tonight, save all that kindness for yourself.',
    calm: 'Quiet, steady days nourish the heart best. May your days stay smooth as pour-over coffee.',
  },
  // 13 Feisty
  {
    bright: 'Hmph, now that’s more like it! Stay radiant—don’t let anyone rain on your parade.',
    tired: 'Which annoying task wore you out?! Close that laptop! Nobody’s allowed to bug you tonight.',
    drift: 'Zone out proudly! Anyone rushes you, I’ll hiss at ’em. Rest easy.',
    hug: 'Ugh, who dared upset you?! Come smooth my fur and cool down—you’re under my protection!',
    calm: 'Rare peaceful day with zero drama—too lazy to even puff up, so I’ll just chill with you.',
  },
  // 14 Mysterious
  {
    bright: 'The star chart says this lightness in your step will attract even more sweet surprises.',
    tired: 'Fatigue is the cosmos reminding you to call your energy back home. Close your heart’s door gently and sleep.',
    drift: 'In the quiet gaps of daydreaming, inspiration and warmth drift softly toward you.',
    hug: 'Every passing heartache is just a speck of dust in the long story—moonlight will smooth it over.',
    calm: 'When the heart is clear and still, even the wind chimes sing a lullaby for you.',
  },
  // 15 Zen
  {
    bright: 'Smooth sailing and a light heart—savor every sunny second of right now.',
    tired: 'Whatever’s big can wait for tomorrow’s sunrise. Tonight’s only agenda: pet cat, warm shower, early bed.',
    drift: 'No rush, no grind—spacing out is valid business. Breathe in, breathe out, drop those shoulders.',
    hug: 'Let things unfold, and let yourself be soft when you need to. You never have to tough it out here.',
    calm: 'Nothing weighing on the mind—that’s peak human bliss. Warm tea, steady heart.',
  },
];

export function moodReplyOf(dna, moodId = 'calm') {
  const g = geneMap(dna);
  const idx = g.temper & 15;
  const bank = isEn() ? MOOD_REPLIES_EN : MOOD_REPLIES;
  const set = bank[idx] || bank[0];
  return set[moodId] || set.calm;
}

/* ------------------------------- 窗台软装小物系统（免费情感解锁 + 矢量手绘 SVG） ------------------------------- */

export const WINDOW_DECOR_ITEMS = [
  // 左窗角
  {
    id: 'plant', slot: 'left', name: '龟背竹小盆栽', nameEn: 'Mini Monstera', desc: '默认拥有 · 屋里的一抹森系绿意', descEn: 'Unlocked · A touch of forest green',
    check: () => ({ ok: true, hint: pick('已拥有', 'Owned') }),
  },
  {
    id: 'candle', slot: 'left', name: '雪松香薰蜡烛', nameEn: 'Cedar Candle', desc: '完成 1 次今日心情打卡解锁', descEn: 'Unlock by logging 1 mood check-in',
    check: (soc) => ({ ok: (soc.moodLogs || []).length >= 1, hint: pick(`心情打卡 ${(soc.moodLogs || []).length}/1`, `Mood check-ins ${(soc.moodLogs || []).length}/1`) }),
  },
  {
    id: 'sunflower', slot: 'left', name: '暖阳向日葵瓶', nameEn: 'Sunny Vase', desc: '收获 1 颗邻里爪印或串门留爪印解锁', descEn: 'Unlock by getting or leaving 1 neighbor pawprint',
    check: (soc) => ({ ok: (soc.pawCount || 0) >= 1 || (soc.guestbook || []).length >= 1, hint: pick('与邻居互留 1 颗爪印', 'Exchange 1 pawprint with a neighbor') }),
  },
  // 台面小物
  {
    id: 'yarn', slot: 'center', name: '燕麦毛线球', nameEn: 'Oatmeal Yarn Ball', desc: '默认拥有 · 软乎乎的午后玩具', descEn: 'Unlocked · Soft afternoon toy',
    check: () => ({ ok: true, hint: pick('已拥有', 'Owned') }),
  },
  {
    id: 'latte', slot: 'center', name: '焦糖拿铁茶碟', nameEn: 'Caramel Latte Cup', desc: '任意小猫亲密度达 Lv.2 或解锁 1 项羁绊', descEn: 'Reach Bond Lv.2 with any cat or unlock 1 theme bond',
    check: (soc, _cats, bonds) => {
      const maxLv = Object.values(soc.care || {}).reduce((m, c) => Math.max(m, c?.level || 1), 1);
      return { ok: maxLv >= 2 || (bonds?.doneCount || 0) >= 1, hint: maxLv >= 2 ? pick('已达成', 'Unlocked') : pick('任意小猫亲密度 Lv.2', 'Any cat Bond Lv.2') };
    },
  },
  {
    id: 'cushion', slot: 'center', name: '蕾丝奶油抱枕', nameEn: 'Lace Cream Cushion', desc: '猫舍拥有 3 只小猫或解锁 2 项羁绊', descEn: 'Have 3 cats in cattery or unlock 2 theme bonds',
    check: (_soc, cats, bonds) => ({
      ok: (cats?.length || 0) >= 3 || (bonds?.doneCount || 0) >= 2,
      hint: pick(`猫舍小猫 ${Math.min(3, cats?.length || 0)}/3`, `Cats ${Math.min(3, cats?.length || 0)}/3`),
    }),
  },
  // 右窗檐/窗角
  {
    id: 'books', slot: 'right', name: '手账与热茶杯', nameEn: 'Journal & Tea', desc: '默认拥有 · 属于你的慢时光一角', descEn: 'Unlocked · Your cozy slow-living corner',
    check: () => ({ ok: true, hint: pick('已拥有', 'Owned') }),
  },
  {
    id: 'chime', slot: 'right', name: '木质晴天风铃', nameEn: 'Wooden Wind Chime', desc: '图鉴累计点亮 8 枚特征邮戳解锁', descEn: 'Unlock by collecting 8 Album stamps',
    check: (_soc, _cats, bonds) => ({
      ok: (bonds?.totalStamps || 0) >= 8,
      hint: pick(`图鉴邮戳 ${Math.min(8, bonds?.totalStamps || 0)}/8`, `Album stamps ${Math.min(8, bonds?.totalStamps || 0)}/8`),
    }),
  },
  {
    id: 'driedflower', slot: 'right', name: '法式干花束', nameEn: 'Dried Bouquet', desc: '心情打卡满 3 天或解锁 2 项羁绊', descEn: 'Log 3 mood check-ins or unlock 2 theme bonds',
    check: (soc, _cats, bonds) => ({
      ok: (soc.moodLogs || []).length >= 3 || (bonds?.doneCount || 0) >= 2,
      hint: pick(`心情打卡 ${Math.min(3, (soc.moodLogs || []).length)}/3 天`, `Mood check-ins ${Math.min(3, (soc.moodLogs || []).length)}/3`),
    }),
  },
];

export function evaluateUnlockedDecor(soc = {}, cats = [], bonds = null) {
  const unlocked = new Set();
  const list = WINDOW_DECOR_ITEMS.map((item) => {
    const r = item.check(soc, cats, bonds);
    if (r.ok) unlocked.add(item.id);
    return {
      ...item,
      name: isEn() ? item.nameEn : item.name,
      desc: isEn() ? item.descEn : item.desc,
      unlocked: r.ok,
      hint: r.hint,
    };
  });
  return { list, unlocked };
}

/** 精致低饱和手绘矢量软装小物 SVG */
export function renderDecorSvg(id) {
  switch (id) {
    case 'plant':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <ellipse cx="32" cy="57" rx="16" ry="3.5" fill="rgba(74,50,36,.15)"/>
        <path d="M21 38h22l-3 17a3 3 0 0 1-3 2.5H27a3 3 0 0 1-3-2.5L21 38Z" fill="#d9b799" stroke="#6c4d3a" stroke-width="2"/>
        <rect x="19" y="34" width="26" height="5" rx="2.5" fill="#e6c8ac" stroke="#6c4d3a" stroke-width="2"/>
        <path d="M32 34c-1-10-12-14-14-20 8-2 15 3 15 11" fill="#7fa57c" stroke="#4f6c4d" stroke-width="2" stroke-linejoin="round"/>
        <path d="M32 34c1-12 12-16 15-21-7-2-15 3-15 12" fill="#92b68d" stroke="#4f6c4d" stroke-width="2" stroke-linejoin="round"/>
        <path d="M32 34c0-10-3-18 0-24 4 5 4 14 1 24" fill="#6e946c" stroke="#4f6c4d" stroke-width="2" stroke-linejoin="round"/>
      </svg>`;
    case 'candle':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <ellipse cx="32" cy="57" rx="15" ry="3.5" fill="rgba(74,50,36,.15)"/>
        <circle cx="32" cy="20" r="12" fill="rgba(246,204,122,.28)"/>
        <path d="M32 13c3 4 4.5 7 4.5 9.5a4.5 4.5 0 0 1-9 0C27.5 20 29 17 32 13Z" fill="#f5b856" stroke="#8a5a1e" stroke-width="1.6"/>
        <path d="M32 18c1.4 2 2 3.5 2 4.7a2 2 0 0 1-4 0c0-1.2.6-2.7 2-4.7Z" fill="#fff4cf"/>
        <rect x="20" y="30" width="24" height="26" rx="5" fill="#f7efe3" stroke="#6c4d3a" stroke-width="2"/>
        <rect x="24" y="37" width="16" height="10" rx="2" fill="#ead8c0" stroke="#9e7f63" stroke-width="1.2"/>
        <path d="M27 42h10" stroke="#7d6048" stroke-width="1.4" stroke-linecap="round"/>
      </svg>`;
    case 'sunflower':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <ellipse cx="32" cy="57" rx="14" ry="3.5" fill="rgba(74,50,36,.15)"/>
        <path d="M25 36h14l2 18a3 3 0 0 1-3 3H26a3 3 0 0 1-3-3l2-18Z" fill="#f6efe6" stroke="#6c4d3a" stroke-width="2"/>
        <path d="M32 36V24" stroke="#5d7c58" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="32" cy="18" r="10" fill="#ecc056" stroke="#946a1c" stroke-width="1.8" stroke-dasharray="4 2"/>
        <circle cx="32" cy="18" r="5" fill="#744c33"/>
        <path d="M32 30c-5-2-9-1-10 3 4 2 8 1 10-3Z" fill="#88ab80" stroke="#4f6c4d" stroke-width="1.5"/>
      </svg>`;
    case 'yarn':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <ellipse cx="32" cy="56" rx="17" ry="3.5" fill="rgba(74,50,36,.14)"/>
        <path d="M44 52c6 1 11-1 14-5" fill="none" stroke="#c98574" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="31" cy="40" r="15" fill="#e6b8a8" stroke="#6c4d3a" stroke-width="2"/>
        <path d="M19 34c7-2 16 1 24 8M22 28c8 1 16 6 21 15M18 44c9-5 19-6 27-2" fill="none" stroke="#b37360" stroke-width="1.7" stroke-linecap="round"/>
      </svg>`;
    case 'latte':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <ellipse cx="32" cy="56" rx="19" ry="4" fill="rgba(74,50,36,.15)"/>
        <path d="M27 25c0-3 2-4 2-7M35 24c0-3 2-4 2-7" fill="none" stroke="rgba(130,104,84,.5)" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M45 36h4a5 5 0 0 1 0 10h-5" fill="none" stroke="#6c4d3a" stroke-width="2.2"/>
        <path d="M18 33h28l-2.5 16a7 7 0 0 1-7 6h-9a7 7 0 0 1-7-6L18 33Z" fill="#fffaf3" stroke="#6c4d3a" stroke-width="2"/>
        <ellipse cx="32" cy="33" rx="14" ry="4" fill="#c7976b" stroke="#6c4d3a" stroke-width="1.8"/>
        <path d="M29 33c1.5-1.5 4.5-1.5 6 0-1.5 1.5-4.5 1.5-6 0Z" fill="#fff7ec"/>
      </svg>`;
    case 'cushion':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <ellipse cx="32" cy="57" rx="22" ry="4" fill="rgba(74,50,36,.14)"/>
        <rect x="11" y="34" width="42" height="22" rx="11" fill="#f3dce2" stroke="#7d5360" stroke-width="2"/>
        <path d="M18 45h28" stroke="#d5a6b5" stroke-width="1.8" stroke-dasharray="4 4" stroke-linecap="round"/>
        <circle cx="32" cy="45" r="3.2" fill="#fff8f9" stroke="#7d5360" stroke-width="1.5"/>
      </svg>`;
    case 'books':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <ellipse cx="32" cy="57" rx="20" ry="3.5" fill="rgba(74,50,36,.14)"/>
        <rect x="13" y="45" width="38" height="10" rx="3" fill="#d9c2a7" stroke="#6c4d3a" stroke-width="2"/>
        <rect x="17" y="36" width="32" height="9" rx="3" fill="#e5cfd4" stroke="#6c4d3a" stroke-width="2"/>
        <path d="M25 22h14l-1.5 11a4 4 0 0 1-4 3h-3a4 4 0 0 1-4-3L25 22Z" fill="#fffaf2" stroke="#6c4d3a" stroke-width="1.9"/>
        <path d="M38 25h3a3 3 0 0 1 0 6h-3.5" fill="none" stroke="#6c4d3a" stroke-width="1.8"/>
      </svg>`;
    case 'chime':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <path d="M32 4v8" stroke="#7d5f49" stroke-width="2" stroke-linecap="round"/>
        <path d="M18 24a14 14 0 0 1 28 0v4H18v-4Z" fill="#f6e9d7" stroke="#6c4d3a" stroke-width="2"/>
        <path d="M24 28v13M32 28v18M40 28v13" stroke="#9e7f63" stroke-width="1.8" stroke-linecap="round"/>
        <rect x="29" y="46" width="6" height="12" rx="2" fill="#d79682" stroke="#6c4d3a" stroke-width="1.6"/>
      </svg>`;
    case 'driedflower':
      return `<svg viewBox="0 0 64 64" class="decor-svg" aria-hidden="true">
        <ellipse cx="32" cy="57" rx="14" ry="3.5" fill="rgba(74,50,36,.14)"/>
        <path d="M25 36h14l3 18a3 3 0 0 1-3 3H25a3 3 0 0 1-3-3l3-18Z" fill="#efe2d0" stroke="#6c4d3a" stroke-width="2"/>
        <path d="M32 36L24 17M32 36V14M32 36l9-18" stroke="#7d644f" stroke-width="1.9" stroke-linecap="round"/>
        <circle cx="24" cy="16" r="4" fill="#d994a7"/>
        <circle cx="32" cy="13" r="4.5" fill="#e8c37c"/>
        <circle cx="41" cy="17" r="4" fill="#c7b5dc"/>
        <path d="M25 43h14" stroke="#b97865" stroke-width="2.2" stroke-linecap="round"/>
      </svg>`;
    default:
      return '';
  }
}

/* ------------------------------- 小猫偷偷去串门异步奇遇 ------------------------------- */

export function buildWanderStory(catName, dna, targetHouseName) {
  const p = personaOf(dna);
  const pool = isEn()
    ? [
      `While you were busy, "${catName}" packed a tiny satchel and snuck over to "${targetHouseName}", sunbathed all afternoon, and brought back 2 dried fish!`,
      `"${catName}" secretly visited "${targetHouseName}" today, charmed everyone as a ${p.temper.tag}, and trotted home with 2 dried fish.`,
      `Following a warm afternoon breeze, "${catName}" wandered into "${targetHouseName}", loafed beside their kitties for half an hour, and brought back 2 dried fish for you.`,
      `"${catName}" just returned from visiting "${targetHouseName}" with a high tail, saying the sun was lovely—and brought 2 dried fish as souvenirs!`,
    ]
    : [
      `趁你专心忙碌的时候，「${catName}」背着小布包溜去了「${targetHouseName}」，在窗台蹭了一下午太阳，还带回 2 条小鱼干！`,
      `「${catName}」今天偷偷去「${targetHouseName}」做客，凭借${p.temper.tag}的魅力赢得满屋夸夸，揣着 2 条小鱼干回家啦。`,
      `午后微风吹过，「${catName}」顺着花香摸进了「${targetHouseName}」，和那边的小猫排排坐发呆半小时，带回 2 条小鱼干分你。`,
      `「${catName}」刚刚从「${targetHouseName}」串门回来，尾巴翘得老高，说那边的阳光很暖，顺便带了 2 条小鱼干作伴手礼！`,
    ];
  const seed = (new Date().getDate() + (dna?.[0] ?? 0) + (dna?.[3] ?? 0)) % pool.length;
  return pool[seed];
}

/* ------------------------------- 性状 / 隐性基因检索与血脉溯源 ------------------------------- */

const LOCUS_INDEX_BY_KEY = new Map(LOCI.map((l, i) => [l.k, i]));

export function defaultTraitFilter() {
  return { locusKey: null, alleleIdx: null, scope: 'any', rareRecOnly: false, query: '' };
}

export function hasTraitFilter(f) {
  if (!f) return false;
  return Boolean(f.rareRecOnly || (f.locusKey && f.alleleIdx !== null && f.alleleIdx !== undefined) || (f.query && f.query.trim()));
}

export function traitFilterLabel(f) {
  if (!hasTraitFilter(f)) return '';
  const parts = [];
  const scopePrefix = isEn()
    ? (f.scope === 'rec' ? 'Recessive · ' : f.scope === 'dom' ? 'Dominant · ' : '')
    : (f.scope === 'rec' ? '仅隐性·' : f.scope === 'dom' ? '仅显性·' : '');
  if (f.locusKey && f.alleleIdx !== null && f.alleleIdx !== undefined) {
    const i = LOCUS_INDEX_BY_KEY.get(f.locusKey);
    const locus = i !== undefined ? LOCI[i] : null;
    const val = locus ? alleleLabel(locus, f.alleleIdx) : '';
    if (locus && val) parts.push(`${scopePrefix}${locusLabel(locus)}·${val}`);
  } else if (f.query && f.query.trim()) {
    parts.push(isEn() ? `${scopePrefix}Search "${f.query.trim()}"` : `${scopePrefix}搜「${f.query.trim()}」`);
  }
  if (f.rareRecOnly) parts.push(pick('含稀有隐性', 'Has Rare Recessive'));
  return parts.join(' + ');
}

/** 评估单只猫是否命中性状/隐性筛选条件，并返回用于卡片展示的命中徽章文案 */
export function evalTraitFilter(dna, f) {
  if (!dna || dna.length < LOCI.length) return { matched: false, hitTag: null };
  if (!hasTraitFilter(f)) return { matched: true, hitTag: null };

  let rareRecHit = null;
  if (f.rareRecOnly) {
    const secrets = hiddenSecretsOf(dna, 3).filter((s) => s.recWeight <= 4);
    if (!secrets.length) return { matched: false, hitTag: null };
    rareRecHit = isEn() ? `Rec·${secrets[0].recLabel}` : `隐·${secrets[0].rec}`;
  }

  const scope = f.scope || 'any';

  if (f.locusKey && f.alleleIdx !== null && f.alleleIdx !== undefined) {
    const i = LOCUS_INDEX_BY_KEY.get(f.locusKey);
    if (i === undefined) return { matched: false, hitTag: null };
    const locus = LOCI[i];
    const domIdx = expressedAllele(i, dna[i]);
    const recIdx = dna[i] & 0x0f;
    const domHit = domIdx === f.alleleIdx;
    const recHit = recIdx === f.alleleIdx;
    const ok = scope === 'dom' ? domHit : scope === 'rec' ? recHit : (domHit || recHit);
    if (!ok) return { matched: false, hitTag: null };
    const val = alleleLabel(locus, f.alleleIdx);
    const prefix = isEn()
      ? (scope === 'rec' ? 'Rec' : (domHit && recHit ? 'Both' : domHit ? 'Dom' : 'Rec'))
      : (scope === 'rec' ? '隐' : (domHit && recHit ? '双' : domHit ? '显' : '隐'));
    return { matched: true, hitTag: `${prefix}·${val}` };
  }

  const q = (f.query || '').trim().toLowerCase();
  if (q) {
    let best = null;
    for (let i = 0; i < LOCI.length; i++) {
      const locus = LOCI[i];
      const domIdx = expressedAllele(i, dna[i]);
      const recIdx = dna[i] & 0x0f;
      const checkVal = (idx, isRec) => {
        const zhVal = locus.v[idx] || '';
        const dispVal = alleleLabel(locus, idx);
        if (zhVal === '无' && q !== '无' && q !== 'none' && q !== 'solid') return;
        const hay = `${locus.zh}${zhVal} ${locus.zh}·${zhVal} ${locus.en || ''} ${dispVal} ${locus.en || ''}·${dispVal}`.toLowerCase();
        if (!hay.includes(q)) return;
        const w = weightOf(locus, idx);
        const exact = (zhVal.toLowerCase() === q || dispVal.toLowerCase() === q) ? 0 : 1;
        const score = exact * 100 + w + (isRec ? 0.5 : 0);
        if (!best || score < best.score) {
          const pfx = isEn() ? (isRec ? 'Rec' : 'Dom') : (isRec ? '隐' : '显');
          best = { score, tag: `${pfx}·${dispVal}` };
        }
      };
      if (scope !== 'rec') checkVal(domIdx, false);
      if (scope !== 'dom') checkVal(recIdx, true);
    }
    if (!best) return { matched: false, hitTag: null };
    return { matched: true, hitTag: best.tag };
  }

  return { matched: true, hitTag: rareRecHit };
}

/** 汇总一组猫里存在的性状与数量，供筛选抽屉展示实时计数胶囊 */
export function summarizeTraitCounts(dnaList, { scope = 'any', query = '', limit = 14 } = {}) {
  const map = new Map();
  const q = (query || '').trim().toLowerCase();

  for (const dna of dnaList || []) {
    if (!dna || dna.length < LOCI.length) continue;
    for (let i = 0; i < LOCI.length; i++) {
      const locus = LOCI[i];
      const domIdx = expressedAllele(i, dna[i]);
      const recIdx = dna[i] & 0x0f;
      const hitIndices = new Set();
      if (scope !== 'rec') hitIndices.add(domIdx);
      if (scope !== 'dom') hitIndices.add(recIdx);

      for (const aIdx of hitIndices) {
        const val = locus.v[aIdx];
        const dispVal = alleleLabel(locus, aIdx);
        if (!val || (val === '无' && q !== '无' && q !== 'none' && q !== 'solid')) continue;
        if (q) {
          const hay = `${locus.zh}${val} ${locus.zh}·${val} ${locus.en || ''} ${dispVal} ${locus.en || ''}·${dispVal}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        const key = `${locus.k}:${aIdx}`;
        let entry = map.get(key);
        if (!entry) {
          const w = weightOf(locus, aIdx);
          entry = {
            locusIdx: i,
            locusKey: locus.k,
            locusZh: locus.zh,
            locusLabel: locusLabel(locus),
            alleleIdx: aIdx,
            alleleZh: val,
            alleleLabel: dispVal,
            weight: w,
            tier: tierOf(w),
            count: 0,
          };
          map.set(key, entry);
        }
        entry.count += 1;
      }
    }
  }

  const list = [...map.values()];
  if (q) {
    list.sort((a, b) => {
      const aExact = (a.alleleZh.toLowerCase() === q || a.alleleLabel.toLowerCase() === q) ? 0 : 1;
      const bExact = (b.alleleZh.toLowerCase() === q || b.alleleLabel.toLowerCase() === q) ? 0 : 1;
      return aExact - bExact || b.count - a.count || a.weight - b.weight;
    });
  } else {
    list.sort((a, b) => a.weight - b.weight || b.count - a.count || a.locusIdx - b.locusIdx);
  }
  return list.slice(0, limit);
}

/** 找出两只猫共享的稀有显/隐性基因（用于繁育页「找同隐性搭档」快筛） */
export function findSharedRareGenes(dnaA, dnaB) {
  if (!dnaA || !dnaB || dnaA.length < LOCI.length || dnaB.length < LOCI.length) return [];
  const hits = [];
  for (let i = 0; i < LOCI.length; i++) {
    const locus = LOCI[i];
    const aDom = expressedAllele(i, dnaA[i]);
    const aRec = dnaA[i] & 0x0f;
    const bDom = expressedAllele(i, dnaB[i]);
    const bRec = dnaB[i] & 0x0f;

    const candidates = new Set([aDom, aRec]);
    for (const idx of candidates) {
      if (locus.v[idx] === '无') continue;
      const w = weightOf(locus, idx);
      if (w > 4) continue;
      const bHas = bDom === idx || bRec === idx;
      if (!bHas) continue;
      const involvesRec = aRec === idx || bRec === idx;
      if (!involvesRec) continue;
      hits.push({
        locusIdx: i,
        locusKey: locus.k,
        locusZh: locus.zh,
        locusLabel: locusLabel(locus),
        alleleIdx: idx,
        alleleZh: locus.v[idx],
        alleleLabel: alleleLabel(locus, idx),
        weight: w,
        tier: tierOf(w),
        bothRec: aRec === idx && bRec === idx,
      });
    }
  }
  hits.sort((a, b) => (b.bothRec ? 1 : 0) - (a.bothRec ? 1 : 0) || a.weight - b.weight);
  return hits;
}

/** 血脉基因溯源：推断主角每个基因座的显/隐性等位基因来自哪位祖先，或为隐性觉醒/变异 */
export function traceGeneOrigins(catDna, pedigree) {
  const out = new Map();
  if (!catDna || !pedigree) return out;
  const pA = pedigree.parents?.[0] || null;
  const pB = pedigree.parents?.[1] || null;
  if (!pA && !pB) return out;

  const gpA = pedigree.grandparents?.[0] || [null, null];
  const gpB = pedigree.grandparents?.[1] || [null, null];

  const checkCarrier = (dna, i, idx) => {
    if (!dna || dna.length <= i) return null;
    const dom = expressedAllele(i, dna[i]) === idx;
    const rec = (dna[i] & 0x0f) === idx;
    if (!dom && !rec) return null;
    return { dom, rec };
  };

  const gpTag = (gpPair, roles, i, idx) => {
    const hits = [];
    for (let k = 0; k < 2; k++) {
      if (checkCarrier(gpPair?.[k], i, idx)) hits.push(roles[k]);
    }
    return hits.length ? `·${hits[0]}` : '';
  };

  const traceOne = (i, idx, isRec) => {
    const aHit = checkCarrier(pA, i, idx);
    const bHit = checkCarrier(pB, i, idx);

    if (!aHit && !bHit) {
      return pA && pB ? { label: pick('✦ 稀有变异', '✦ Rare Mutation'), cls: 'origin-mut' } : null;
    }

    // 主角表现为显性，但父母双方都没有显性表达（仅靠隐性携带觉醒）
    if (!isRec && (!aHit || !aHit.dom) && (!bHit || !bHit.dom)) {
      const from = isEn()
        ? (aHit && bHit ? 'Both Rec' : aHit ? 'Sire Rec' : 'Dam Rec')
        : (aHit && bHit ? '双亲隐性' : aHit ? '爸爸隐性' : '妈妈隐性');
      const gp = aHit
        ? gpTag(gpA, isEn() ? ['Pat. G.Sire', 'Pat. G.Dam'] : ['爷爷', '奶奶'], i, idx)
        : gpTag(gpB, isEn() ? ['Mat. G.Sire', 'Mat. G.Dam'] : ['外公', '外婆'], i, idx);
      return { label: isEn() ? `✦ Awakened (${from}${gp})` : `✦ 隐性觉醒(${from}${gp})`, cls: 'origin-wake' };
    }

    if (aHit && bHit) {
      return { label: pick('← 双亲遗传', '← Both Parents'), cls: 'origin-both' };
    }
    if (aHit) {
      const kind = isEn() ? (aHit.dom ? ' Dom' : ' Rec') : (aHit.dom ? '显' : '隐');
      const gp = gpTag(gpA, isEn() ? ['Pat. G.Sire', 'Pat. G.Dam'] : ['爷爷', '奶奶'], i, idx);
      return { label: isEn() ? `← Sire${kind}${gp}` : `← 爸爸${kind}${gp}`, cls: 'origin-a' };
    }
    const kind = isEn() ? (bHit.dom ? ' Dom' : ' Rec') : (bHit.dom ? '显' : '隐');
    const gp = gpTag(gpB, isEn() ? ['Mat. G.Sire', 'Mat. G.Dam'] : ['外公', '外婆'], i, idx);
    return { label: isEn() ? `← Dam${kind}${gp}` : `← 妈妈${kind}${gp}`, cls: 'origin-b' };
  };

  for (let i = 0; i < LOCI.length; i++) {
    const domIdx = expressedAllele(i, catDna[i]);
    const recIdx = catDna[i] & 0x0f;
    const dInfo = traceOne(i, domIdx, false);
    if (dInfo) out.set(`${i}:d`, dInfo);
    const rInfo = traceOne(i, recIdx, true);
    if (rInfo) out.set(`${i}:r`, rInfo);
  }
  return out;
}
