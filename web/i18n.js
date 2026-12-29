// CellCat — 轻量双语（中文 / English）模块（浏览器与 Node 共用）

const STORAGE_KEY = 'cellcat.lang';
const listeners = new Set();

function readStoredLang() {
  try {
    if (typeof localStorage !== 'undefined') {
      const v = localStorage.getItem(STORAGE_KEY);
      if (v === 'en' || v === 'zh') return v;
    }
  } catch (_) {}
  return 'zh';
}

let currentLang = readStoredLang();

export const getLang = () => currentLang;
export const isEn = () => currentLang === 'en';
export const pick = (zh, en) => (currentLang === 'en' ? en : zh);

export function onLangChange(fn) {
  if (typeof fn === 'function') listeners.add(fn);
  return () => listeners.delete(fn);
}

const STATIC_TEXT = {
  title: { zh: '暖暖猫舍 · CellCat', en: 'Warm Cattery · CellCat' },
  hudHomeAria: { zh: '回到猫舍', en: 'Back to Cattery' },
  hudTitle: { zh: '暖暖猫舍', en: 'Warm Cattery' },
  hudSubDefault: { zh: '营业中', en: 'Open' },
  hudTasksAria: { zh: '查看猫舍动态与记录', en: 'View cattery activity & logs' },
  hudTasksLbl: { zh: '猫舍动态', en: 'Activity' },
  hudBalanceAria: { zh: '我的钻石', en: 'My Diamonds' },
  hudBalanceJoin: { zh: '去入驻', en: 'Join' },
  hudMore: { zh: '更多', en: 'More' },
  hudHelp: { zh: '玩法小册子', en: 'Guidebook' },
  hudSound: { zh: '轻柔音效', en: 'Soft SFX' },
  hudSoundAria: { zh: '切换音效开关', en: 'Toggle sound effects' },
  hudLang: { zh: 'English / 中文', en: '中文 / English' },
  hudLangAria: { zh: '切换中英文界面', en: 'Switch language (EN / 中文)' },
  offlineMsg: { zh: '信号走丢啦，暂时连不上猫舍', en: 'Signal lost — unable to reach the cattery' },
  offlineRetry: { zh: '重新连接', en: 'Reconnect' },
  tabDen: { zh: '猫舍', en: 'Cattery' },
  tabBreed: { zh: '繁育', en: 'Breed' },
  tabMarket: { zh: '集市', en: 'Market' },
  tabMe: { zh: '我的', en: 'Me' },
};

export function t(key, vars = {}) {
  const entry = STATIC_TEXT[key];
  let out = entry ? (currentLang === 'en' ? entry.en : entry.zh) : key;
  for (const [k, v] of Object.entries(vars)) {
    out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}

export function applyStaticI18n() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = currentLang === 'en' ? 'en' : 'zh-CN';
  document.title = t('title');

  const setText = (sel, text) => {
    const node = document.querySelector(sel);
    if (node) node.textContent = text;
  };
  const setAttr = (sel, attr, val) => {
    const node = document.querySelector(sel);
    if (node) node.setAttribute(attr, val);
  };

  setAttr('#hud-home', 'aria-label', t('hudHomeAria'));
  setText('#hud-title', t('hudTitle'));
  setAttr('#hud-tasks', 'aria-label', t('hudTasksAria'));
  setText('#hud-tasks .task-lbl', t('hudTasksLbl'));
  setAttr('#hud-balance', 'aria-label', t('hudBalanceAria'));
  setAttr('#hud-more', 'aria-label', t('hudMore'));
  setAttr('#hud-more', 'title', t('hudMore'));
  setAttr('#hud-help', 'aria-label', t('hudHelp'));
  setAttr('#hud-help', 'title', t('hudHelp'));
  setText('#hud-help .hud-menu-lbl', t('hudHelp'));
  setAttr('#hud-sound', 'aria-label', t('hudSoundAria'));
  setAttr('#hud-sound', 'title', t('hudSoundAria'));
  setText('#hud-sound .hud-menu-lbl', t('hudSound'));
  setAttr('#hud-lang', 'aria-label', t('hudLangAria'));
  setAttr('#hud-lang', 'title', t('hudLangAria'));
  setText('#hud-lang .hud-menu-lbl', t('hudLang'));
  setText('#offline span', t('offlineMsg'));
  setText('#offline-retry', t('offlineRetry'));

  const tabs = [
    ['den', 'tabDen'],
    ['breed', 'tabBreed'],
    ['market', 'tabMarket'],
    ['me', 'tabMe'],
  ];
  for (const [tab, key] of tabs) {
    const label = t(key);
    setAttr(`#tabs button[data-tab="${tab}"]`, 'aria-label', label);
    setText(`#tabs button[data-tab="${tab}"] .lbl`, label);
  }
}

export function setLang(lang) {
  const next = lang === 'en' ? 'en' : 'zh';
  if (next === currentLang) return;
  currentLang = next;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, next);
  } catch (_) {}
  applyStaticI18n();
  for (const fn of listeners) {
    try { fn(next); } catch (_) {}
  }
}

export function toggleLang() {
  setLang(currentLang === 'en' ? 'zh' : 'en');
  return currentLang;
}
