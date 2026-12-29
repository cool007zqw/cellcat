// CellCat — English Diary Bank (used by web/diary.js when lang === 'en')

import { LOCI, alleleLabel } from './loci.js';
import { geneMap } from './gene.js';

export const TEMPER_DIARY_EN = [
  // 0 Gentle
  {
    moods: ['Cozy', 'Soft', 'Peaceful', 'Cuddly', 'Warm'],
    openings: [
      'Tucked my paws under my chest; my heart feels as warm as a sun-baked quilt.',
      'Heard your footsteps by the window and my tail started swaying gently on its own.',
      'Been a good kitty waiting by the sill—even my purrs feel extra soft today.',
    ],
    closings: [
      'Everything feels safe as long as you are near.',
      'Saving my warmest nuzzle just for when you get back.',
      'Hope your day was as gentle as the breeze in the cattery.',
    ],
  },
  // 1 Curious
  {
    moods: ['Curious', 'Alert', 'Sparkly', 'Nosy', 'Playful'],
    openings: [
      'Spotted a tiny sunbeam dancing across the rug and investigated it for twenty minutes.',
      'My ears twitched at every little rustle outside the window today.',
      'Found a mysterious dust mote floating by—obviously I had to inspect it up close.',
    ],
    closings: [
      'Wonder what new surprises tomorrow will bring!',
      'Can’t wait to sniff out whatever you bring home next.',
      'There’s always something magical hiding in this cozy room.',
    ],
  },
  // 2 Tsundere
  {
    moods: ['Hmph', 'Blushing', 'Pouty', 'Secretly Happy', 'Coy'],
    openings: [
      'I-it’s not like I was waiting by the door for you or anything… I just happened to sit here.',
      'Turned my back on the window, though my ears kept listening for your keys.',
      'Pretended to ignore the sunbeam, then secretly rolled around in it anyway.',
    ],
    closings: [
      'Hmph, I guess I’ll allow three extra head pats tonight.',
      'Don’t get the wrong idea—I only purred because the cushion was comfy!',
      'Fine… maybe I missed you just a tiny bit.',
    ],
  },
  // 3 Lazy
  {
    moods: ['Sleepy', 'Loafing', 'Dreamy', 'Drowsy', 'Chill'],
    openings: [
      'Melted into a flat little pancake in the warmest corner of the windowsill.',
      'Yawned so slowly I forgot what I was about to do and went right back to napping.',
      'Mastered the art of doing absolutely nothing while soaking up afternoon sun.',
    ],
    closings: [
      'Five more minutes… or maybe fifty.',
      'Clocking out early to dream about dried fish.',
      'Life is best lived at 0.5x speed.',
    ],
  },
  // 4 Playful
  {
    moods: ['Hyped', 'Bouncy', 'Joyful', 'Zippy', 'Cheery'],
    openings: [
      'Did three zoomie laps around the cushions just to burn off my morning excitement!',
      'Bounced from the sofa to the windowsill—full battery all day long!',
      'Chased my own tail in a circle until I got dizzy and flopped over laughing.',
    ],
    closings: [
      'Every single day with you feels like a mini party!',
      'Ready for round two whenever you grab the wand!',
      'High-paw! Let’s have even more fun tomorrow!',
    ],
  },
  // 5 Aloof
  {
    moods: ['Poised', 'Serene', 'Cool', 'Composed', 'Dignified'],
    openings: [
      'Sat upright on the high shelf, surveying the cattery with quiet elegance.',
      'Kept my whiskers impeccably groomed while watching the clouds drift past.',
      'Enjoyed a dignified hour of solitude before deciding you were worthy of my company.',
    ],
    closings: [
      'You may consider my presence a rare compliment.',
      'Quiet evenings like this suit a refined kitty.',
      'Only you get to see me curl up off-duty.',
    ],
  },
  // 6 Clingy
  {
    moods: ['Needy', 'Loving', 'Sweet', 'Sticky', 'Affectionate'],
    openings: [
      'Missed you the very second you stepped away—kept staring at your favorite spot.',
      'Curled up on the sweater that smells like you so I wouldn’t feel lonely.',
      'Practiced my sweetest meow in case you came back early today.',
    ],
    closings: [
      'Stay right here forever, okay? ♡',
      'My favorite place in the whole world is your lap.',
      'Sending you ten thousand tiny headbutts!',
    ],
  },
  // 7 Foodie
  {
    moods: ['Hungry', 'Satisfied', 'Snacky', 'Yummy', 'Plump'],
    openings: [
      'My ears perked up at 0.1s speed when I thought I heard a treat bag crinkle.',
      'Dreamed of a mountain of crispy dried fish and strawberry mousse.',
      'Checked my food bowl twice just in case a snack fairy visited.',
    ],
    closings: [
      'Well-fed kitties have the fluffiest cheeks!',
      'Already looking forward to tonight’s dinner.',
      'Everything tastes sweeter when you’re around.',
    ],
  },
  // 8 Shy
  {
    moods: ['Bashful', 'Timid', 'Soft-hearted', 'Snug', 'Safe'],
    openings: [
      'Peeked out from behind the lace curtain, then relaxed when I realized it was just you.',
      'Kept my paws tucked tight in my little blanket fort all afternoon.',
      'Listened to the gentle breeze and felt brave enough to stretch out on the sill.',
    ],
    closings: [
      'With you here, nothing feels scary anymore.',
      'Thank you for always speaking so softly to me.',
      'Giving you a tiny, shy paw-tap ♡',
    ],
  },
  // 9 Brave
  {
    moods: ['Heroic', 'Fearless', 'Proud', 'Gallant', 'Bold'],
    openings: [
      'Patrolled every corner of the cattery with my chest puffed out—all clear!',
      'Stood guard by the window to chase away any gloomy clouds.',
      'Took my knightly duties very seriously before rewarding myself with a sunbath.',
    ],
    closings: [
      'Leave all the bad vibes to me—I’ll bat them away!',
      'Sir Kitty reporting: cattery morale is 100%!',
      'Always ready to protect your smile.',
    ],
  },
  // 10 Clever
  {
    moods: ['Sly', 'Witty', 'Mischievous', 'Sharp', 'Smug'],
    openings: [
      'Practiced the exact head-tilt that always earns me extra cuddles.',
      'Figured out how to open the sunny curtain all by myself today.',
      'Hid my favorite toy under the cushion just to see if you’d look for it.',
    ],
    closings: [
      'Hehe, you fell for my cutest face again!',
      'Don’t worry, I only use my cleverness for good (and snacks).',
      'Wink—counting on you for tonight’s treats!',
    ],
  },
  // 11 Derpy
  {
    moods: ['Blank', 'Goofy', 'Bubbly', 'Dizzy', 'Happy'],
    openings: [
      'Stared at a blank wall for ten minutes while my brain happily buffered.',
      'Tried to knead the blanket and accidentally kneaded my own tail instead.',
      'Forgot why I walked over to the window, so I just sat down and purred.',
    ],
    closings: [
      'No thoughts, just vibes and purrs!',
      'Sometimes being a little silly is the best way to be.',
      'Blinked slowly at you—did you catch it?',
    ],
  },
  // 12 Graceful
  {
    moods: ['Elegant', 'Refined', 'Poetic', 'Graceful', 'Lovely'],
    openings: [
      'Sat with my front paws neatly together, looking straight out of a storybook.',
      'Watched the afternoon light paint golden stripes across the wooden floor.',
      'Enjoyed a tranquil tea-time moment with immaculate posture.',
    ],
    closings: [
      'May your evening be as smooth as warm milk tea.',
      'Every quiet moment with you feels like art.',
      'A gentle bow of the head—until tomorrow.',
    ],
  },
  // 13 Feisty
  {
    moods: ['Spicy', 'Sassy', 'Fierce', 'Puffed', 'Softened'],
    openings: [
      'Got mad at a sunbeam for moving away, so I swatted it twice!',
      'Puffed up my tail like a bottle brush just for dramatic effect.',
      'Acted tough all morning, then immediately melted the moment you scratched my chin.',
    ],
    closings: [
      'Hey—don’t stop petting when it’s just getting good!',
      'Only you are allowed to poke my chubby cheeks.',
      'Hmph, I suppose today wasn’t bad at all.',
    ],
  },
  // 14 Mysterious
  {
    moods: ['Mystic', 'Dreamy', 'Starry', 'Enigmatic', 'Serene'],
    openings: [
      'Listened to the wind chimes whispering secrets from distant stars.',
      'Gazed into the evening sky and felt a quiet little spark of magic.',
      'Read the dust motes like a star chart—today’s omen says good luck.',
    ],
    closings: [
      'Sweet dreams are already drifting your way ✦',
      'Our meeting was written in the stars long ago.',
      'Leave any heavy thoughts to the moonlight.',
    ],
  },
  // 15 Zen
  {
    moods: ['Zen', 'Peaceful', 'Mellow', 'Balanced', 'Calm'],
    openings: [
      'Breathed in the warm air, breathed out, and let the afternoon drift by.',
      'Watched the shadows lengthen without a single hurry in the world.',
      'Found pure contentment in a quiet corner and a steady purr.',
    ],
    closings: [
      'Everything unfolds right on time, meow~',
      'No hustle, no rush—just cozy presence.',
      'A calm heart makes every day a good day.',
    ],
  },
];

export const ACTION_LINES_EN = {
  pet: {
    soft: [
      'Melted right into your palm when you petted my head—purred nonstop!',
      'Your gentle strokes made my ears droop happily and my eyes crinkle.',
      'Leaned against your fingers and felt all my worries float away.',
    ],
    play: [
      'Rolled over for belly rubs the second your hand touched my fur!',
      'Bounced up against your palm asking for encore head pats!',
      'Wagged my tail like a metronome while you scratched behind my ears.',
    ],
    tsun: [
      'Allowed you to pet me for a bit—only because your hands are warm, okay?',
      'Pretended to look away, yet leaned right into your chin scratches.',
      'Hmph, your petting technique is… surprisingly acceptable.',
    ],
    zen: [
      'Closed my eyes to your steady, soothing pats—pure mindfulness.',
      'Purred softly under your hand like a warm little teapot.',
      'Drifted halfway to dreamland while you smoothed my coat.',
    ],
  },
  brush: {
    soft: [
      'You brushed my coat so gently it feels like a cloud now!',
      'Loved every stroke of the comb—my fur is silky and gleaming.',
      'Nuzzled your wrist to say thank you for the spa session.',
    ],
    play: [
      'Tried to bat the brush playfully, then sat still to show off my fluffy tail!',
      'After brushing, I’m officially the fluffiest kitty on the block!',
      'Spun around proudly after grooming—look how shiny I am!',
    ],
    tsun: [
      'Sat still for brushing only because tangles are unseemly. Thanks, I guess.',
      'Watch the whiskers! …Okay, that spot behind the ears feels nice.',
      'My coat is spotless now—you did a decent job.',
    ],
    zen: [
      'Brushing away loose fur felt like sweeping away yesterday’s dust.',
      'Peaceful grooming time left my coat soft and my mind clear.',
      'Basked in the sun after brushing, glowing from ears to tail.',
    ],
  },
  fish: {
    soft: [
      'Munched the dried fish you gave me—crunchy, savory, and full of love!',
      'Licked my whiskers clean and gave your hand a grateful little boop.',
      'That tasty fish treat made my whole afternoon sparkle!',
    ],
    play: [
      'Chomped down the dried fish in three happy crunches—encore please!',
      'Did a happy little hop the moment I smelled that crispy fish!',
      'Best snack ever! My tail is wagging at maximum speed!',
    ],
    tsun: [
      'Fine, that dried fish was actually delicious. Don’t tell anyone I said that.',
      'Accepted your snack offering with dignity—and zero crumbs left behind.',
      'Hmph, bribed me with fish again… it worked.',
    ],
    zen: [
      'One crispy fish and a patch of sunlight—simple perfection.',
      'Savored every bite slowly, then curled up for a post-snack nap.',
      'A full tummy brings a peaceful soul.',
    ],
  },
  toy: {
    soft: [
      'Batted at the feather wand with you—didn’t catch it every time, but I loved playing together!',
      'Pounced softly on the ribbon and ran straight back to cuddle.',
      'Any game is my favorite as long as you’re holding the wand.',
    ],
    play: [
      'Pulled off a mid-air leap and caught the feather wand like a pro!',
      'Drifted across the rug chasing the wand—new agility record!',
      'Three hundred rounds with the feather wand and I still want more!',
    ],
    tsun: [
      'Only swatted that wand because it was asking for it—not because I had fun!',
      'Pinned the feather down effortlessly, then licked my paw like it was nothing.',
      'Your wand-waving skills are decent—I might play again tomorrow.',
    ],
    zen: [
      'Gently tapped the swaying feather—joy isn’t about winning.',
      'Took a few unhurried leaps after the wand—just enough exercise.',
      'Enjoyed our quiet back-and-forth rhythm before flopping down.',
    ],
  },
};

export const TIME_SLOTS_EN = [
  {
    name: 'Dawn',
    scenes: [
      'Soft morning light slanted across the windowsill while the cattery was quiet.',
      'Stretched big at sunrise as cool dew lingered outside the warm room.',
      'Golden dawn turned the floor into warm toast while I patrolled the rug.',
    ],
  },
  {
    name: 'Morning',
    scenes: [
      'Morning sunbeams filled the cushions, making it impossible not to purr.',
      'Watched tiny dust motes dance in the bright morning light.',
      'A gentle morning breeze lifted the curtain, bringing fresh garden scents.',
    ],
  },
  {
    name: 'Noon',
    scenes: [
      'Midday warmth wrapped the whole cattery in sleepy coziness.',
      'At high noon I toasted myself in the sun like a fresh croissant.',
      'Quiet noon shadows curled up beside me while I daydreamed.',
    ],
  },
  {
    name: 'Afternoon',
    scenes: [
      'Afternoon light turned honey-gold, drifting slowly across the sill.',
      'Tea-time arrived—quiet, warm, and perfect for thinking of you.',
      'Leaf shadows swayed on the wall like a gentle silent film.',
    ],
  },
  {
    name: 'Evening',
    scenes: [
      'Sunset painted the windowpanes peach-pink as the evening breeze cooled.',
      'Warm lamps clicked on at dusk, making the whole room feel like a hug.',
      'Watched the clouds turn tangerine from the sill while waiting for you.',
    ],
  },
  {
    name: 'Night',
    scenes: [
      'Stars twinkled outside while a soft nightlight kept us company.',
      'Everything grew hush-quiet, with only gentle breathing in the room.',
      'Moonlight climbed onto the sill as I curled my tail tight for sleep.',
    ],
  },
];

export function seasonHintEn(month, dayOfWeek, hour, rng) {
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const isNight = hour >= 18 || hour < 6;
  const pickOne = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  if (isWeekend && rng() < 0.45) {
    return pickOne(['Weekend vibes make cuddles even sweeter', 'So glad to spend a slow weekend with you', 'The weekend finally arrived']);
  }
  if (isNight) {
    if (month >= 3 && month <= 5) return pickOne(['The spring night breeze feels soft', 'Faint blossoms scent the evening air']);
    if (month >= 6 && month <= 8) return pickOne(['Cool summer night air feels refreshing', 'Quiet summer evening made for sleep']);
    if (month >= 9 && month <= 11) return pickOne(['Crisp autumn night calls for warm lamps', 'Evening air smells faintly of osmanthus']);
    return pickOne(['Winter night feels extra cozy inside', 'Glad to have warm lights and you on a chilly night']);
  }
  if (month >= 3 && month <= 5) return pickOne(['Spring breeze is soft and sweet', 'Sunlight feels fresh outside']);
  if (month >= 6 && month <= 8) return pickOne(['Nice and cool indoors today', 'Gentle summer breeze drifts by']);
  if (month >= 9 && month <= 11) return pickOne(['Crisp autumn sun feels golden', 'Clear skies made for sunbathing']);
  return pickOne(['Winter sunbeams feel extra precious', 'Snuggling up indoors feels like a warm quilt']);
}

export function collectTraitSnippetsEn(dna, rng) {
  const g = geneMap(dna);
  const pickOne = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const coat = alleleLabel(LOCI[1], g.coat) || 'Cream';
  const pattern = LOCI[2].v[g.pattern] !== '无' ? alleleLabel(LOCI[2], g.pattern) : '';
  const eyes = alleleLabel(LOCI[4], g.eyes) || 'Amber';
  const ears = alleleLabel(LOCI[6], g.ears);
  const tail = alleleLabel(LOCI[7], g.tail);
  const headwear = LOCI[15].v[g.headwear] !== '无' ? alleleLabel(LOCI[15], g.headwear) : '';
  const neck = LOCI[16].v[g.neck] !== '无' ? alleleLabel(LOCI[16], g.neck) : '';
  const wings = LOCI[18].v[g.wings] !== '无' ? alleleLabel(LOCI[18], g.wings) : '';
  const halo = LOCI[19].v[g.halo] !== '无' ? alleleLabel(LOCI[19], g.halo) : '';
  const aura = LOCI[31].v[g.aura] !== '无' ? alleleLabel(LOCI[31], g.aura) : '';
  const voice = alleleLabel(LOCI[30], g.voice) || 'Meow';

  const coatDesc = pattern ? `${coat} (${pattern})` : coat;
  const snippets = [
    `Groomed my ${coatDesc} coat until it shone like sugar frosting in the sun.`,
    `Blinked my ${eyes} eyes at the light—even my reflection looked extra cute today.`,
    `Let out a soft "${voice}" at the window breeze, sending good luck your way.`,
  ];
  if (LOCI[7].v[g.tail] !== '无尾') snippets.push(`Swished my ${tail} tail lazily in pure contentment.`);
  if (LOCI[6].v[g.ears] !== '尖立') snippets.push(`Twitched my ${ears} ears the moment I heard your footsteps.`);
  if (headwear) snippets.push(`Tilted my head to adjust my ${headwear}—gotta look sharp for you!`);
  if (neck) snippets.push(`Showed off my ${neck}—definitely the fashion icon of the cattery.`);
  if (wings) snippets.push(`Flapped my ${wings} wings and almost hovered half an inch off the rug!`);
  if (halo) snippets.push(`My ${halo} halo glowed softly, warming the pages of my journal.`);
  if (aura) snippets.push(`A gentle ${aura} aura shimmered around me all afternoon.`);
  return pickOne(snippets);
}

export function roommateSnippetEn(roommate, voiceGroup, rng) {
  if (!roommate) return '';
  const pickOne = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const pools = {
    soft: [
      `Sunbathed side-by-side with ${roommate} on the sill, though you’re still my favorite.`,
      `Shared a cozy forehead groom with ${roommate} while waiting by the door.`,
    ],
    play: [
      `Had an epic cardboard-box showdown with ${roommate}—we agreed to take turns as royalty!`,
      `Raced ${roommate} twice around the cushions chasing a sunbeam!`,
    ],
    tsun: [
      `${roommate} tried to steal my sunny spot, so I gave a dignified glare.`,
      `Bickered with ${roommate} a little, yet we both looked at the door when you came home.`,
    ],
    zen: [
      `Yawned in perfect sync with ${roommate}—cattery telepathy is real.`,
      `Loafed quietly beside ${roommate}, turning the afternoon into poetry.`,
    ],
  };
  return pickOne(pools[voiceGroup] || pools.soft);
}

export function bondOrFeastSnippetEn(catName, ctx, rng) {
  const pickOne = (arr) => arr[Math.floor(rng() * arr.length) % arr.length];
  const treats = Array.isArray(ctx.feastNames) ? ctx.feastNames.filter(Boolean) : [];
  if (treats.length && rng() < 0.55) {
    const t = pickOne(treats);
    return pickOne([
      `Still daydreaming about the "${t}" you treated me to—so sweet!`,
      `Doodled a tiny "${t}" in my journal to remember our tea time.`,
    ]);
  }
  const lv = Number(ctx.careLevel || 1);
  if (lv >= 7) {
    return pickOne([
      `After all these days together, I recognize you just by your breathing.`,
      `${catName}’s journal is thick with pages—every single one about your kindness.`,
    ]);
  }
  if (lv >= 4) {
    return pickOne([
      `We’re so in sync now—I even know your mood by how you open the door.`,
      `Living in "${ctx.houseName || 'Warm Cattery'}" makes me feel like the luckiest kitty.`,
    ]);
  }
  return pickOne([
    `Getting used to your routine—every day ahead feels bright and warm.`,
    `Still new to "${ctx.houseName || 'Warm Cattery'}", and it’s even cozier than I dreamed.`,
  ]);
}
