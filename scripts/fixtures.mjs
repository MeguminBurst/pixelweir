import { writeFileSync } from 'node:fs'
import { launch } from './chrome.mjs'
const range = (n) => Array.from({ length: n }, (_, i) => i)
const tree = (x, y, h) =>
  `<g fill="#173e3d" transform="translate(${x} ${y}) scale(${h})"><rect x="-2" y="-40" width="4" height="40"/><path d="M0 -114 L16 -73 H11 L24 -48 H14 L32 -12 H-32 L-14 -48 H-24 L-11 -73 H-16 Z"/></g>`
function vector(after) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="620" viewBox="0 0 1000 620">
<rect width="1000" height="620" fill="#faf7ee"/>
<g font-family="Arial" fill="#152f2f">
<g transform="translate(50 41)" stroke="#1f4941" stroke-width="3" fill="none">${[0, 1, 2].map((i) => `<path d="M0 ${i * 7} Q10 ${-8 + i * 7} 20 ${i * 7} T40 ${i * 7}"/>`).join('')}</g>
<text x="105" y="57" font-weight="bold" font-size="28" letter-spacing="-1">Stillwater</text>
<g font-size="15" font-weight="bold"><text x="522" y="54">Journal</text><text x="625" y="54">Destinations</text><text x="761" y="54">About</text></g>
<rect x="865" y="30" width="87" height="36" rx="18" fill="none" stroke="#395951"/><text x="908" y="53" text-anchor="middle" font-size="14">${after ? '18:05' : '17:58'}</text>
<path d="M50 91H950 M50 538H950" stroke="#c2c8b9"/>
<text x="50" y="167" font-size="14" letter-spacing="3" font-weight="bold" fill="#71754c">ISLAND NOTES　 /　 04</text>
<g font-family="Georgia,serif" font-size="80" letter-spacing="-4"><text x="45" y="262">A slower</text><text x="45" y="348">coastline.</text></g>
<text x="51" y="394" font-size="19" fill="#566860">Small harbours, long evenings.</text>
<rect x="50" y="434" rx="27" width="230" height="54" fill="${after ? '#d44b2f' : '#183e39'}"/><text x="77" y="468" fill="white" font-size="17" font-weight="bold">Explore the coast</text><path d="M232 469 L246 455 M233 455 H246V468" fill="none" stroke="#fff" stroke-width="2"/>
<defs><clipPath id="window"><rect x="442" y="120" width="508" height="389" rx="14"/></clipPath></defs>
<g clip-path="url(#window)">
<rect x="442" y="120" width="508" height="389" fill="#f5dda8"/>
<circle cx="${after ? 793 : 773}" cy="${after ? 205 : 200}" r="${after ? 57 : 49}" fill="${after ? '#cf3429' : '#f28742'}"/>
<path d="M436 291L518 234L556 264L617 204L687 287L718 264L761 295L846 263L955 287V388H434Z" fill="#e2a46c"/>
<path d="M435 332L552 259L613 309L686 273L743 307L786 299L892 216L965 262V368H435Z" fill="#ad8262"/>
<path d="M437 269L537 280L615 339L721 314L769 336L930 260L972 285V409H431Z" fill="#567f72"/>
<path d="M440 356 Q620 337 769 363 T964 365 V516H440Z" fill="#8db8ae"/>
${range(33)
  .map(
    (i) =>
      `<path d="M${474 + ((i * 187) % 425)} ${364 + ((i * 37) % 118)}h${15 + ((i * 3) % 51)}" stroke="#ede6c0" stroke-linecap="round" stroke-width="2.5"/>`,
  )
  .join('')}
<path d="M440 330L534 357L630 364L689 386L530 380L435 420Z" fill="#2d5c50"/>
<path d="M970 318L871 348L838 378L783 390L935 395L970 409Z" fill="#2d5c50"/>
<path d="M660 428h56l-7 9h-37Z" fill="#28433e"/><path d="M692 422H663L692 377Z M697 422H712L697 387Z" fill="#fff9e9"/>
<path d="M440 434 L541 422L581 457L689 498L791 458L889 443L962 401V519H440Z" fill="#173e3d"/>
${range(12)
  .map((i) => tree(449 + i * 11, 441 + (i % 4) * 4, 0.45 + ((i * 17) % 9) / 12))
  .join('')}
${range(10)
  .map((i) => tree(830 + i * 15, 465 - i * 4, 0.52 + (i % 5) / 6))
  .join('')}
<g stroke="#653d2d" stroke-width="2.5" fill="none"><path d="M514 180q8 -4 15 5q5 -9 11 -8 M558 166q8 -4 15 5q5 -9 11 -8"/></g>
</g><text x="50" y="581" letter-spacing="3" font-size="13" fill="#5c6660">FIELD JOURNAL　/　SUMMER</text><g fill="#9fa89e">${[0, 1, 2, 3].map((i) => `<rect x="${698 + 56 * i}" y="573" width="48" height="5" rx="2" fill="${i === (after ? 2 : 1) ? '#235343' : '#d1d2c6'}"/>`).join('')}</g>
</g></svg>`
}
const browser = await launch()
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1000, height: 620 } })
  for (const key of ['before', 'after']) {
    const svg = vector(key === 'after')
    await page.setContent('<style>body{margin:0}</style>' + svg)
    await page.screenshot({ path: 'examples/' + key + '.png' })
  }
} finally {
  await browser.close()
}
writeFileSync(
  'examples/ignore-clock.json',
  JSON.stringify({ threshold: 24, ignore: [{ x: 861, y: 23, w: 94, h: 46 }] }, null, 2) + '\n',
)
