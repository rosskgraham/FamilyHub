// Preparing a photo (AB#144): read once, decode only from those bytes, and try a failed step again before giving up,
// as a phone's decoder can fail once and work the next time (InvalidStateError on Ross's phone).
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { makePrepare, PhotoStepFailed } from './photos.svelte.ts';
import type { DisplayCopy } from './photo-files.ts';

const copy: DisplayCopy = { jpeg: new Blob(['jpeg'], { type: 'image/jpeg' }), width: 1920, height: 1440 };
const invalid = () => new DOMException('The source image could not be decoded.', 'InvalidStateError');

/** A made-up JPEG, as a picked File that counts how often it's read, and can fail the first reads. */
async function picked(failReads = 0) {
	const bytes = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#7fb3e8' } })
		.jpeg()
		.toBuffer();
	const file = new File([bytes], 'whatsapp.jpg', { type: 'image/jpeg' });
	let reads = 0;
	const read = file.arrayBuffer.bind(file);
	file.arrayBuffer = async () => {
		reads++;
		if (reads <= failReads) throw new DOMException('A requested file could not be read.', 'NotReadableError');
		return read();
	};
	return { file, reads: () => reads };
}

describe('preparing a photo', () => {
	it('reads the file once, and decodes from those bytes, never the file again', async () => {
		const { file, reads } = await picked();
		const shrink = vi.fn(async (_blob: Blob, _data?: Uint8Array) => copy);

		const prepared = await makePrepare({ shrink, sleep: async () => {} })(file);

		expect(prepared.kind).toBe('ready');
		expect(reads()).toBe(1);
		const [blob, data] = shrink.mock.calls[0]!;
		expect(blob).not.toBe(file);
		expect(blob.type).toBe('image/jpeg');
		expect(new Uint8Array(await blob.arrayBuffer())).toEqual(data);
	});

	it('tries a failed decode again after a short pause, and carries on when it works', async () => {
		const { file } = await picked();
		const shrink = vi.fn().mockRejectedValueOnce(invalid()).mockResolvedValue(copy);
		const sleep = vi.fn(async () => {});

		const prepared = await makePrepare({ shrink, sleep })(file);

		expect(prepared).toMatchObject({ kind: 'ready', width: 1920 });
		expect(shrink).toHaveBeenCalledTimes(2);
		expect(sleep).toHaveBeenCalledWith(200);
	});

	it('gives up after three tries, saying the error and the step', async () => {
		const { file } = await picked();
		const shrink = vi.fn().mockRejectedValue(invalid());
		const sleep = vi.fn(async () => {});

		const failed = makePrepare({ shrink, sleep })(file);

		await expect(failed).rejects.toBeInstanceOf(PhotoStepFailed);
		await expect(failed).rejects.toMatchObject({ name: 'InvalidStateError', step: 'decode' });
		expect(shrink).toHaveBeenCalledTimes(3);
		expect(sleep.mock.calls).toEqual([[200], [500]]);
	});

	it('tries a failed read again too, and names it the read step if it never works', async () => {
		const once = await picked(1);
		expect((await makePrepare({ shrink: async () => copy, sleep: async () => {} })(once.file)).kind).toBe('ready');
		expect(once.reads()).toBe(2);

		const never = await picked(3);
		await expect(makePrepare({ shrink: async () => copy, sleep: async () => {} })(never.file)).rejects.toMatchObject({
			name: 'NotReadableError',
			step: 'read'
		});
	});

	it('names the encode step when the copy can’t be encoded', async () => {
		const { file } = await picked();
		const encodeFailed = new PhotoStepFailed('encode', invalid());
		const shrink = vi.fn().mockRejectedValue(encodeFailed);

		await expect(makePrepare({ shrink, sleep: async () => {} })(file)).rejects.toMatchObject({
			name: 'InvalidStateError',
			step: 'encode'
		});
	});
});
