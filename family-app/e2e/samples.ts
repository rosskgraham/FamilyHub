// Made-up sample images for the photos tests (AB#144), drawn here with sharp: never a real photo. The camera
// photo has a made-up EXIF date, an orientation and a GPS position, which the app must not send.
import sharp from 'sharp';

export interface Sample {
	name: string;
	mimeType: string;
	buffer: Buffer;
}

/** The EXIF date of the camera photo, and where it says it was taken (made up). */
export const TAKEN = '2026:11:28 14:12:05';

/**
 * A JPEG as a camera stores it, 4000×3000 unless asked for another size (a 50 MP phone camera is 8160×6120), red on the left and blue on the right, with EXIF orientation 6 (turn
 * 90° clockwise to show it), so shown upright it's 3000×4000, red at the top and blue at the bottom.
 */
export async function cameraJpeg(name = 'camera.jpg', width = 4000, height = 3000): Promise<Sample> {
	const blue = await sharp({ create: { width: width / 2, height, channels: 3, background: '#1040e0' } })
		.png()
		.toBuffer();
	const buffer = await sharp({ create: { width, height, channels: 3, background: '#e01010' } })
		.composite([{ input: blue, left: width / 2, top: 0 }])
		.withMetadata({ orientation: 6 })
		.withExifMerge({
			IFD0: { Make: 'Sample Camera' },
			IFD2: { DateTimeOriginal: TAKEN },
			IFD3: {
				GPSLatitudeRef: 'N',
				GPSLatitude: '51/1 30/1 0/1',
				GPSLongitudeRef: 'W',
				GPSLongitude: '0/1 7/1 0/1'
			}
		})
		.jpeg({ quality: 90 })
		.toBuffer();
	return { name, mimeType: 'image/jpeg', buffer };
}

/** A small plain image, made different by its colour. */
export async function plain(format: 'jpeg' | 'png' | 'webp', colour: string, name: string): Promise<Sample> {
	const image = sharp({ create: { width: 800, height: 600, channels: 3, background: colour } });
	const buffer = await image[format]().toBuffer();
	return { name, mimeType: `image/${format}`, buffer };
}

/** Not really a HEIC: just the first bytes of one, which is all the app looks at before refusing it. */
export function heic(name = 'IMG_0001.heic'): Sample {
	const buffer = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(32)]);
	return { name, mimeType: 'image/heic', buffer };
}

/** Not really a GIF either. */
export function gif(name = 'party.gif'): Sample {
	return { name, mimeType: 'image/gif', buffer: Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]) };
}

// Drawn scenes for screenshots, as the mockups draw them: a sky, a sun and the ground, each with a made-up date.
const SCENES = [
	{ sky: ['#7FB3E8', '#CFE6F7'], ground: '#3F8F5A', sun: [0.65, 0.22] },
	{ sky: ['#F59E62', '#FBD38D'], ground: '#2B3A55', sun: [0.6, 0.48] },
	{ sky: ['#9AD0EC', '#E3F4FB'], ground: '#E9D7A7', sun: [0.2, 0.22] },
	{ sky: ['#88C9BF', '#D4F1EC'], ground: '#2F6F73', sun: [0.1, 0.14] },
	{ sky: ['#E6A86E', '#F7D9B0'], ground: '#8C5A3C', sun: [0.22, 0.35] }
];

/** A made-up scene as a camera JPEG, taken at the EXIF date given ("2026:11:28 14:12:00"). */
export async function scene(index: number, taken: string, name = `scene-${index}.jpg`): Promise<Sample> {
	const { sky, ground, sun } = SCENES[index % SCENES.length]!;
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900">
		<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
		<rect width="1200" height="900" fill="url(#s)"/>
		<circle cx="${sun[0]! * 1200}" cy="${sun[1]! * 900}" r="100" fill="#FFE7A3"/>
		<rect y="560" width="1200" height="340" fill="${ground}"/>
	</svg>`;
	const buffer = await sharp(Buffer.from(svg))
		.withExifMerge({ IFD2: { DateTimeOriginal: taken } })
		.jpeg()
		.toBuffer();
	return { name, mimeType: 'image/jpeg', buffer };
}
