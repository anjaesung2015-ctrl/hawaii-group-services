// 음식 그림 — 직접 그린 단순한 SVG 아이콘 (외부 사진 없음). 식단 예시·단백질 음식표·접시 그림에 쓴다.
(function (root, factory) {
  const F = factory();
  if (typeof module === 'object' && module.exports) module.exports = F; else root.WKFOOD = F;
})(typeof self !== 'undefined' ? self : this, function () {
  const BOWL = (fill, top) => `<path d="M6 24h36a18 16 0 0 1-36 0z" fill="#E9E4DA"/><path d="M6 24h36" stroke="#C9C1B3" stroke-width="2"/>${top || ''}<path d="M9 24h30" stroke="${fill}" stroke-width="0"/>`;
  const I = {
    egg: '<ellipse cx="24" cy="26" rx="17" ry="14" fill="#FFFFFF" stroke="#E2DDD3" stroke-width="1.5"/><circle cx="25" cy="25" r="7" fill="#F5B82E"/><circle cx="23" cy="23" r="2" fill="#FFE08A"/>',
    rice: BOWL('#fff', '<path d="M8 24c2-9 9-13 16-13s14 4 16 13z" fill="#FFFFFF" stroke="#E2DDD3" stroke-width="1"/><g fill="#EDE8DF"><ellipse cx="17" cy="19" rx="1.6" ry="1"/><ellipse cx="24" cy="15" rx="1.6" ry="1"/><ellipse cx="30" cy="19" rx="1.6" ry="1"/><ellipse cx="22" cy="21" rx="1.6" ry="1"/></g>'),
    oats: BOWL('#fff', '<path d="M8 24c3-6 9-8 16-8s13 2 16 8z" fill="#E8D3A8"/><g fill="#C9A86A"><circle cx="16" cy="21" r="1.5"/><circle cx="22" cy="19" r="1.5"/><circle cx="28" cy="21" r="1.5"/><circle cx="33" cy="22" r="1.3"/></g><circle cx="25" cy="22" r="2.5" fill="#E04F5F"/>'),
    soup: BOWL('#fff', '<path d="M8 24c3-4 9-5 16-5s13 1 16 5z" fill="#E7A65A"/><circle cx="18" cy="22" r="2" fill="#6BB36B"/><rect x="26" y="20" width="4" height="3" rx="1" fill="#FFFFFF"/>'),
    salad: BOWL('#fff', '<path d="M9 24c0-6 4-9 8-9 1-4 5-6 8-4 3-2 8-1 9 3 4 0 6 4 5 10z" fill="#5DAA4F"/><circle cx="20" cy="19" r="2.5" fill="#E2483D"/><circle cx="30" cy="20" r="2" fill="#F2C94C"/><path d="M14 22c3-3 6-3 8 0M26 16c3-2 6-1 7 2" stroke="#3E8A3A" stroke-width="1.5" fill="none"/>'),
    chicken: '<path d="M10 30c-2-9 6-17 16-17 8 0 14 5 13 12-1 8-9 12-17 12-6 0-11-2-12-7z" fill="#E9C08C"/><path d="M15 28c4-4 10-6 18-5M14 33c5-2 11-3 17-2" stroke="#C99A5E" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
    beef: '<path d="M8 25c0-8 8-13 17-13 9 0 15 5 15 12 0 8-8 13-17 13-9 0-15-4-15-12z" fill="#B5473A"/><path d="M12 22c5 2 9 2 13-1s9-3 12 0" stroke="#F3E3D3" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M8 25c0-8 8-13 17-13 9 0 15 5 15 12" stroke="#F3E3D3" stroke-width="2" fill="none"/>',
    pork: '<path d="M9 26c0-8 7-12 15-12s15 4 15 11-7 12-15 12S9 33 9 26z" fill="#F0B2A0"/><path d="M14 20c6-3 14-3 20 1" stroke="#FFFFFF" stroke-width="2.4" fill="none" stroke-linecap="round"/>',
    lamb: '<path d="M8 28c0-8 7-13 14-13 8 0 13 5 13 11 0 7-6 11-13 11-8 0-14-3-14-9z" fill="#9E5B3F"/><rect x="33" y="24" width="10" height="4" rx="2" fill="#F4EBDD"/><circle cx="43" cy="23.5" r="2.5" fill="#F4EBDD"/><circle cx="43" cy="28.5" r="2.5" fill="#F4EBDD"/>',
    salmon: '<path d="M6 30l30-14c4 2 6 6 5 10L12 37c-4-1-6-4-6-7z" fill="#F08A5D"/><path d="M14 31l20-9M18 34l20-9M11 28l19-9" stroke="#FFD2BC" stroke-width="1.6"/>',
    fish: '<path d="M6 24c6-8 16-10 26-6l8-6v24l-8-6c-10 4-20 2-26-6z" fill="#8FA9C2"/><circle cx="13" cy="22" r="1.8" fill="#24313D"/><path d="M20 19c2 3 2 7 0 10" stroke="#6E8AA5" stroke-width="1.6" fill="none"/>',
    tuna: '<rect x="8" y="17" width="32" height="20" rx="4" fill="#9AA5B1"/><ellipse cx="24" cy="17" rx="16" ry="5" fill="#C6CDD4"/><ellipse cx="24" cy="17" rx="12" ry="3.2" fill="#D9B48A"/><rect x="8" y="23" width="32" height="7" fill="#2F80C3"/>',
    tofu: '<path d="M10 20l12-6 16 5v14l-12 6-16-5z" fill="#FFFDF5" stroke="#E2DDD3" stroke-width="1.4"/><path d="M10 20l16 5 12-6M26 25v14" stroke="#E2DDD3" stroke-width="1.4" fill="none"/>',
    yogurt: '<path d="M12 16h24l-3 22H15z" fill="#FFFFFF" stroke="#D8D2C6" stroke-width="1.5"/><rect x="11" y="13" width="26" height="4" rx="2" fill="#7DB3E8"/><path d="M14 22h20" stroke="#7DB3E8" stroke-width="2"/>',
    milk: '<path d="M16 10h16v6l4 6v18H12V22l4-6z" fill="#FFFFFF" stroke="#D8D2C6" stroke-width="1.5"/><rect x="12" y="26" width="24" height="8" fill="#5B9BD5"/><rect x="16" y="7" width="16" height="4" rx="1" fill="#5B9BD5"/>',
    shake: '<path d="M14 14h20l-2 26H16z" fill="#3B3F46"/><rect x="13" y="9" width="22" height="6" rx="2" fill="#D9480F"/><rect x="17" y="22" width="14" height="8" rx="1" fill="#F4F3F1"/><path d="M20 26h8" stroke="#D9480F" stroke-width="2"/>',
    banana: '<path d="M10 14c0 14 8 22 22 22 4 0 6-2 6-3-12 0-20-6-22-19z" fill="#F5D33B" stroke="#D9B21E" stroke-width="1.3"/><path d="M10 14l-1-3" stroke="#6B5B2A" stroke-width="2.5" stroke-linecap="round"/>',
    apple: '<path d="M24 16c-4-3-14-2-14 9 0 8 6 15 10 15 2 0 3-1 4-1s2 1 4 1c4 0 10-7 10-15 0-11-10-12-14-9z" fill="#E2483D"/><path d="M24 16c0-4 1-6 3-8" stroke="#6B4A2A" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M26 12c3-3 7-3 8-1-2 3-5 3-8 1z" fill="#5DAA4F"/>',
    potato: '<path d="M8 28c-1-8 7-14 17-14 9 0 15 5 15 11 0 7-8 12-18 12-8 0-13-3-14-9z" fill="#B46A7C"/><path d="M11 27c4-6 12-9 25-6" stroke="#E7A9B6" stroke-width="1.5" fill="none"/><circle cx="18" cy="31" r="1.2" fill="#8A4A5A"/><circle cx="30" cy="30" r="1.2" fill="#8A4A5A"/>',
    bread: '<path d="M12 40V22c-4-1-5-5-4-8 2-5 9-6 16-6s14 1 16 6c1 3 0 7-4 8v18z" fill="#D9A15B"/><path d="M15 38V21c-3-1-4-3-3-6 2-3 7-4 12-4s10 1 12 4c1 3 0 5-3 6v17z" fill="#F3D9A9"/>',
    nuts: '<g fill="#B07A47" stroke="#8A5A30" stroke-width="1"><ellipse cx="17" cy="22" rx="6" ry="9" transform="rotate(-30 17 22)"/><ellipse cx="30" cy="20" rx="6" ry="9" transform="rotate(25 30 20)"/><ellipse cx="24" cy="32" rx="6" ry="9" transform="rotate(85 24 32)"/></g>',
  };

  const icon = (k, size = 40) => (I[k] ? `<svg class="food" viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${I[k]}</svg>` : '');

  // 식단 예시 끼니별 그림 — 언어 파일 menus[목표].meals 와 같은 순서
  const MENU_ICONS = {
    cut: [['egg', 'yogurt', 'oats', 'banana'], ['rice', 'chicken', 'salad'], ['shake', 'apple'], ['fish', 'potato', 'salad']],
    keep: [['egg', 'bread', 'milk', 'apple'], ['rice', 'beef', 'salad'], ['banana', 'yogurt'], ['rice', 'tofu', 'egg', 'soup']],
    bulk: [['oats', 'milk', 'egg', 'banana'], ['rice', 'beef', 'salad'], ['bread', 'apple'], ['shake', 'rice'], ['rice', 'fish', 'nuts']],
  };
  // 단백질 음식표 — data.js FOODS 순서
  const FOOD_ICONS = ['chicken', 'beef', 'pork', 'lamb', 'salmon', 'fish', 'tuna', 'egg', 'tofu', 'yogurt', 'milk', 'shake'];

  // 한 접시 나누기: 왼쪽 절반 채소, 오른쪽 위 단백질, 오른쪽 아래 탄수화물
  function plate() {
    const g = (k, x, y, s) => `<g transform="translate(${x} ${y}) scale(${s / 48})">${I[k]}</g>`;
    return `<svg class="plate" viewBox="0 0 200 200" role="img" aria-hidden="true">
      <circle cx="100" cy="100" r="96" fill="#E9E4DA"/><circle cx="100" cy="100" r="84" fill="#FFFFFF"/>
      <path d="M100 16a84 84 0 0 0 0 168z" fill="#DDEFD6"/><path d="M100 16a84 84 0 0 1 84 84H100z" fill="#FBE0D3"/><path d="M100 100h84a84 84 0 0 1-84 84z" fill="#FBEFC9"/>
      <path d="M100 16v168M100 100h84" stroke="#FFFFFF" stroke-width="4"/>
      ${g('salad', 18, 38, 64)}${g('salad', 30, 104, 60)}${g('chicken', 104, 26, 54)}${g('fish', 140, 56, 42)}${g('rice', 104, 104, 54)}${g('potato', 138, 132, 44)}
    </svg>`;
  }

  return { I, icon, MENU_ICONS, FOOD_ICONS, plate };
});
