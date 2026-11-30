import { describe, expect, it, vi } from 'vitest';

// A made-up client, so the sign-in address can be built. Nothing here reaches Google or reads the Hub's data.
vi.mock('$app/env/private', () => ({ GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-secret' }));

const { signInUrl } = await import('./auth.ts');

describe('signInUrl', () => {
	it('asks Google only for the Calendars, read-only, and the Hub’s own Drive files: not Tasks (AB#121)', () => {
		const url = new URL(signInUrl('http://localhost:3000/auth/google/callback', 'state-1'));
		expect(url.searchParams.get('scope')!.split(' ')).toEqual([
			'https://www.googleapis.com/auth/calendar.readonly',
			'https://www.googleapis.com/auth/drive.file'
		]);
	});
});
