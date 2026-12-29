// 默认关闭常驻循环动画（省电降温）；点击触发的反馈动画照常播放
try {
  if (localStorage.getItem('cellcat.motion') !== 'full') document.documentElement.classList.add('reduced-motion');
  if (localStorage.getItem('cellcat.lang') === 'en') document.documentElement.lang = 'en';
  var tm = localStorage.getItem('cellcat.theme') || 'auto';
  var hr = new Date().getHours();
  if (tm === 'night' || (tm === 'auto' && (hr >= 20 || hr < 6))) {
    document.documentElement.dataset.theme = 'night';
    var mt = document.querySelector('meta[name="theme-color"]');
    if (mt) mt.setAttribute('content', '#181622');
  }
} catch (_) {
  document.documentElement.classList.add('reduced-motion');
}
