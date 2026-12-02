// Draws the sample photos the Photos tab shows with sample data (AB#146): a sky, a sun and the ground, as in
// design/mockups/photos. Never real photos. Run it from app/ after changing a drawing: `node scripts/sample-photos.mjs`.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'static', 'sample-photos');

// The mockup's twelve drawings: sky, ground, and where the sun is. Two are portrait.
const photos = [
	{ sky: '#F59E62, #FBD38D', ground: '#2B3A55, #1B2538', sun: '#FFF4D6', sy: 48, gh: 34, flat: true },
	{ sky: '#7FB3E8, #CFE6F7', ground: '#3F8F5A, #2E6B43' },
	{ sky: '#88C9BF, #D4F1EC', ground: '#2F6F73, #1E4D50', gh: 25, flat: true, sx: 10, sy: 14 },
	{ sky: '#9AD0EC, #E3F4FB', ground: '#E9D7A7, #D8BF84', gh: 30, flat: true, sx: 20 },
	{ sky: '#A1C4FD, #C2E9FB', ground: '#77B255, #4E8A3A', gh: 38, sx: 52, ss: 14, portrait: true },
	{ sky: '#FFB4A2, #FFE5D9', ground: '#B5838D, #6D6875', sx: 40, sy: 30 },
	{ sky: '#F9D976, #F39F86', ground: '#3E5151, #232F2F', gh: 30, flat: true, sy: 52, ss: 22 },
	{ sky: '#5B6F95, #A7B6D1', ground: '#5F7F4E, #42603A', sun: '#E8EEF8', ss: 12, sx: 75, gh: 55 },
	{ sky: '#E6A86E, #F7D9B0', ground: '#8C5A3C, #5E3B27', gh: 48, sx: 22, sy: 35, portrait: true },
	{ sky: '#24305E, #4B5D99', ground: '#141B33, #0B1022', sun: '#F5F1DA', ss: 10, sx: 70, sy: 15 },
	{ sky: '#B8C6DB, #F5F7FA', ground: '#9AA5B1, #6B7785', gh: 60 },
	{ sky: '#C8E7FF, #F0F8FF', ground: '#FFFFFF, #DCE6F0', gh: 45, sun: '#FFF6C9' }
];

function html(p, width, height) {
	const { sx = 65, sy = 22, ss = 18, gh = 42, sun = '#FFE7A3' } = p;
	const radius = p.flat ? '0' : '50% 50% 0 0 / 30% 30% 0 0';
	return `<body style="margin:0"><div style="position:relative;overflow:hidden;width:${width}px;height:${height}px;
		background:linear-gradient(${p.sky})">
		<div style="position:absolute;left:${sx}%;top:${sy}%;width:${ss}%;aspect-ratio:1;border-radius:50%;background:${sun}"></div>
		<div style="position:absolute;left:-10%;right:-10%;bottom:0;height:${gh}%;background:linear-gradient(${p.ground});
			border-radius:${radius}"></div></div></body>`;
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [i, p] of photos.entries()) {
	const [width, height] = p.portrait ? [810, 1080] : [1440, 1080];
	await page.setViewportSize({ width, height });
	await page.setContent(html(p, width, height));
	const name = `${String(i + 1).padStart(2, '0')}.jpg`;
	await page.screenshot({ path: join(out, name), type: 'jpeg', quality: 80 });
	console.log(name, width, height);
}
await browser.close();
