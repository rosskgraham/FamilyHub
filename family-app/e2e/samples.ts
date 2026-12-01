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
 * A 4000×3000 JPEG as a camera stores it, red on the left and blue on the right, with EXIF orientation 6 (turn
 * 90° clockwise to show it), so shown upright it's 3000×4000, red at the top and blue at the bottom.
 */
export async function cameraJpeg(name = 'camera.jpg'): Promise<Sample> {
	const blue = await sharp({ create: { width: 2000, height: 3000, channels: 3, background: '#1040e0' } })
		.png()
		.toBuffer();
	const buffer = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#e01010' } })
		.composite([{ input: blue, left: 2000, top: 0 }])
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
