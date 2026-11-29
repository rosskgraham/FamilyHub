import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } from '$app/env/private';
import { readJson, remove, writeJson } from '../store.ts';
import { forLogs, googleError, SignInNeeded, signInWatch } from './errors.ts';

export { GoogleRefused, SignInNeeded } from './errors.ts';

// Read Calendars, never change them; read and change the Shopping list.
const SCOPES = [
	'https://www.googleapis.com/auth/calendar.readonly',
	'https://www.googleapis.com/auth/tasks',
	// Only the files the Hub creates itself: the Chores backups (ADR 0006).
	'https://www.googleapis.com/auth/drive.file'
];

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
// A request that hangs is as good as none, and holds up the page while it waits.
const TIMEOUT_MS = 10_000;

interface StoredToken {
	refreshToken: string;
}

interface TokenResponse {
	access_token: string;
	expires_in: number;
	refresh_token?: string;
}

function client(): { id: string; secret: string } | null {
	const id = GOOGLE_CLIENT_ID;
	const secret = GOOGLE_CLIENT_SECRET;
	return id && secret ? { id, secret } : null;
}

export function isConfigured(): boolean {
	return client() !== null;
}

/** The Hub's client ID, for a sign-in that starts somewhere other than Google's own page, such as the Nest's. */
export function clientId(): string {
	return client()!.id;
}

export function signInUrl(redirectUri: string, state: string): string {
	const params = new URLSearchParams({
		client_id: client()!.id,
		redirect_uri: redirectUri,
		response_type: 'code',
		scope: SCOPES.join(' '),
		state,
		// Offline access and a fresh consent so Google always returns a refresh token.
		access_type: 'offline',
		prompt: 'consent'
	});
	return `${AUTH_URL}?${params}`;
}

async function requestToken(body: Record<string, string>): Promise<TokenResponse> {
	const { id, secret } = client()!;
	const response = await fetch(TOKEN_URL, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ client_id: id, client_secret: secret, ...body }),
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (response.ok) return (await response.json()) as TokenResponse;
	const problem = (await response.json().catch(() => ({}))) as { error?: string };
	if (problem.error === 'invalid_grant') throw new SignInNeeded();
	throw new Error(`Google token request failed: ${response.status} ${problem.error ?? ''}`.trim());
}

/** A body sent as it is, such as a file, rather than as JSON. */
export interface RawBody {
	contentType: string;
	data: Uint8Array<ArrayBuffer>;
}

export type GoogleRequest = <T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown) => Promise<T>;

/** One sign-in with the Hub's client, and the refresh token it gave, kept in a file of its own. */
export interface GoogleAccount {
	isSignedIn(): Promise<boolean>;
	completeSignIn(code: string, redirectUri: string): Promise<void>;
	signOut(): Promise<void>;
	/** Calls a Google API with this sign-in. Resolves to undefined for an empty response. */
	request: GoogleRequest;
	/** Since when Google has said this sign-in has ended, as an ISO instant, or null. */
	signInEnded(): string | null;
}

export function googleAccount(tokenFile: string): GoogleAccount {
	let cached: { token: string; expiresAt: number } | null = null;
	const ended = signInWatch();

	function remember(response: TokenResponse): string {
		// Renew a minute early so a token never expires mid-request.
		cached = { token: response.access_token, expiresAt: Date.now() + (response.expires_in - 60) * 1000 };
		return response.access_token;
	}

	async function accessToken(): Promise<string> {
		if (cached && cached.expiresAt > Date.now()) return cached.token;
		const stored = await readJson<StoredToken>(tokenFile);
		if (!stored || !client()) throw new SignInNeeded();
		try {
			return remember(await requestToken({ grant_type: 'refresh_token', refresh_token: stored.refreshToken }));
		} catch (e) {
			ended.failed(e);
			throw e;
		}
	}

	return {
		async isSignedIn() {
			return (await readJson<StoredToken>(tokenFile)) !== null;
		},
		async completeSignIn(code, redirectUri) {
			const response = await requestToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
			if (!response.refresh_token) throw new Error('Google did not return a refresh token');
			await writeJson(tokenFile, { refreshToken: response.refresh_token } satisfies StoredToken);
			remember(response);
			ended.worked();
		},
		async signOut() {
			ended.worked();
			cached = null;
			await remove(tokenFile);
		},
		async request<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown): Promise<T> {
			const raw = body instanceof Object && 'contentType' in body && 'data' in body ? (body as RawBody) : null;
			for (let attempt = 0; ; attempt++) {
				const headers: Record<string, string> = { authorization: `Bearer ${await accessToken()}` };
				if (body !== undefined) headers['content-type'] = raw ? raw.contentType : 'application/json';
				const response = await fetch(url, {
					method,
					headers,
					body: raw ? raw.data : body === undefined ? undefined : JSON.stringify(body),
					signal: AbortSignal.timeout(TIMEOUT_MS)
				});
				if (response.ok) {
					ended.worked();
					return (response.status === 204 ? undefined : await response.json()) as T;
				}
				// An access token Google no longer accepts: forget it and try once more.
				if (response.status === 401 && attempt === 0) {
					cached = null;
					continue;
				}
				const said = await response.json().catch(() => null);
				const failure = googleError(response.status, said, `Google API request failed, ${method} ${forLogs(url)}`);
				ended.failed(failure);
				throw failure;
			}
		},
		signInEnded: ended.since
	};
}

// The Household's Google sign-in, for the Calendars, the lists and the backups.
const household = googleAccount('google-token.json');

export const isSignedIn = household.isSignedIn;
export const completeSignIn = household.completeSignIn;
export const signOut = household.signOut;
export const googleSignInEnded = household.signInEnded;

/** Call a Google API, signed in as the Household. Resolves to undefined for an empty response. */
export const googleRequest: GoogleRequest = household.request;

export function googleGet<T>(url: string): Promise<T> {
	return googleRequest<T>('GET', url);
}
