import { describe, expect, it } from 'vitest';
import { RETURN_AFTER_ENDED_MS, nextConversation, returnTarget, parseChange } from './voice.ts';

const at = (seconds: number) => new Date(new Date('2026-12-06T10:00:00Z').getTime() + seconds * 1000);

describe('parseChange', () => {
	it('reads a list message and an alexa message from the event stream', () => {
		expect(parseChange('{"list":"shopping"}')).toEqual({ list: 'shopping' });
		expect(parseChange('{"alexa":"started"}')).toEqual({ alexa: 'started' });
		expect(parseChange('{"alexa":"ended"}')).toEqual({ alexa: 'ended' });
	});

	it('treats anything else as a plain change', () => {
		expect(parseChange('{"alexa":"nope"}')).toEqual({ list: null });
		expect(parseChange('not json')).toEqual({ list: null });
		expect(parseChange('{}')).toEqual({ list: null });
	});
});

describe('nextConversation', () => {
	it('remembers where the screen was when a conversation starts', () => {
		expect(nextConversation(null, at(0), '/week?theme=evening', null)).toEqual({
			from: '/week?theme=evening',
			startedAt: at(0)
		});
	});

	it('keeps the first place while the conversation goes on', () => {
		const first = { from: '/week', startedAt: at(0) };
		expect(nextConversation(first, at(20), '/shopping', null)).toBe(first);
	});

	it('starts afresh if someone touched the wall since, as they are using it now', () => {
		const first = { from: '/week', startedAt: at(0) };
		expect(nextConversation(first, at(60), '/settings', at(30))).toEqual({ from: '/settings', startedAt: at(60) });
	});
});

describe('returnTarget', () => {
	const conversation = { from: '/week?theme=day', startedAt: at(0) };

	it('goes back to the view it was on, with its query', () => {
		expect(returnTarget(conversation, '/shopping', null)).toBe('/week?theme=day');
		expect(returnTarget(conversation, '/shopping', at(-5))).toBe('/week?theme=day');
	});

	it('stays put if the wall was touched during the conversation', () => {
		expect(returnTarget(conversation, '/shopping', at(5))).toBeNull();
	});

	it('stays put if the screen is no longer on Shopping, or there was no conversation, or it began on Shopping', () => {
		expect(returnTarget(conversation, '/settings', null)).toBeNull();
		expect(returnTarget(null, '/shopping', null)).toBeNull();
		expect(returnTarget({ from: '/shopping', startedAt: at(0) }, '/shopping', null)).toBeNull();
	});

	it('waits 10 seconds after ended', () => {
		expect(RETURN_AFTER_ENDED_MS).toBe(10_000);
	});
});
