// The Day theme until sunset and the Evening theme after it, until sunrise.
import { formatTime } from './time.ts';

export type Theme = 'day' | 'evening';

export const themes: Theme[] = ['day', 'evening'];

/** Today's sunrise and sunset at home, as UK wall-clock times (`HH:mm`). */
export interface SunTimes {
	sunrise: string;
	sunset: string;
}

/** For when the Hub has never heard from Open-Meteo, or shows sample data. Late October in the UK. */
export const sampleSun: SunTimes = { sunrise: '07:05', sunset: '16:40' };

export function themeAt(now: Date, sun: SunTimes): Theme {
	const time = formatTime(now);
	return time >= sun.sunrise && time < sun.sunset ? 'day' : 'evening';
}

/** Chosen in Settings: Auto follows the sun, Light is always the Day theme, Dark always the Evening theme. */
export type ThemeChoice = 'auto' | 'light' | 'dark';

export const themeChoices: ThemeChoice[] = ['auto', 'light', 'dark'];

export const DEFAULT_THEME_CHOICE: ThemeChoice = 'auto';

/** The theme to show now, for the choice made in Settings. */
export function chosenTheme(choice: ThemeChoice, now: Date, sun: SunTimes): Theme {
	if (choice === 'light') return 'day';
	if (choice === 'dark') return 'evening';
	return themeAt(now, sun);
}

/** A Member's colours, as one theme draws them. */
export interface MemberColours {
	/** Event background. */
	bg: string;
	/** Event text on `bg`. */
	fg: string;
	/** The badge behind the initial. */
	solid: string;
	/** The initial, or a tick, on `solid`. */
	on: string;
}

// Slate was Everyone's grey before Everyone's colour could be chosen, and is still its colour unless one is.
// The last five are Google Calendar's, by Google's names, so a Member can have the same colour on the Hub as on their
// phone. Google's own shades are kept where they're readable, and deepened just enough where they aren't.
export const memberColours = [
	'blue',
	'orange',
	'green',
	'purple',
	'slate',
	'pink',
	'yellow',
	'red',
	'blueberry',
	'cherry-blossom',
	'peacock',
	'pistachio',
	'tangerine'
] as const;

export interface Palette {
	/** The page behind the cards. */
	bg: string;
	card: string;
	/** Text, and the one strong fill, such as today's head in the Week view. */
	ink: string;
	/** Text on `ink`. */
	onInk: string;
	/** Text that matters less. */
	dim: string;
	line: string;
	/** Quiet fills: chips, "+N more" and day heads. */
	soft: string;
	/** Behind a new Shopping item's row, fading as it settles in its place (AB#124). */
	flash: string;
	/** The bottom bar's track. */
	segment: string;
	/** The view that's showing, on `segment`. */
	selected: string;
	past: string;
	pastHead: string;
	/** The Next up card on the Today view. */
	hero: string;
	onHero: string;
	heroDim: string;
	/** An empty tick box's border. */
	box: string;
	/** The Stars count. */
	starBg: string;
	starFg: string;
	/** A star's outline, and its fill before it's earned. */
	starLine: string;
	starEmpty: string;
	/** Something needs a grown-up: "Sign in needed", "Offline". */
	warnBg: string;
	warnFg: string;
	/** A message that something didn't work, on `card`. */
	problem: string;
	/** A button that removes something. */
	danger: string;
	onDanger: string;
	/** Energy: House use and Car charging bars, and the line along the top of a cheap or Peak Half-hour. */
	house: string;
	car: string;
	cheap: string;
	peak: string;
	/** Text on `peak`, such as the Settings cog's count when everything only needs watching. */
	onPeak: string;
	/** Behind an Off-peak Half-hour or a Smart-charging slot, the Next cheap tile, and its text. */
	offPeakBg: string;
	slotBg: string;
	cheapFg: string;
	/** The car icon on the Today view's Energy card when the car is plugged in. */
	plugged: string;
	/** Each bin's colour, for its icon on a bin day. */
	binBlue: string;
	binGrey: string;
	binBrown: string;
	binPurple: string;
	/** The cake on a birthday, and its candle's flame. */
	cake: string;
	flame: string;
	/** The Christmas tree in the header's countdown (its star is `flame`), on the page. */
	tree: string;
	/** A chance of rain of 40% or more in the Weather panel, on card and soft. */
	rain: string;
	/**
	 * Word of the day's tiles and keys: a letter in the right place, in the word somewhere else, or not in it. Right is
	 * a dark green and in the word a light orange, so they differ in lightness as well as hue, for anyone colourblind.
	 * Number of the day and the Games list use `wordRight` too.
	 */
	wordRight: string;
	onWordRight: string;
	wordPresent: string;
	onWordPresent: string;
	wordAbsent: string;
	onWordAbsent: string;
	members: Record<(typeof memberColours)[number], MemberColours>;
}

export const palettes: Record<Theme, Palette> = {
	// From the mockups.
	day: {
		bg: '#F3F5F8',
		card: '#FFFFFF',
		ink: '#161B22',
		onInk: '#FFFFFF',
		dim: '#4A5565',
		line: '#C3CBD7',
		soft: '#EDF0F5',
		flash: '#FFEBA8',
		segment: '#E3E8F0',
		selected: '#FFFFFF',
		past: '#E6EAF1',
		pastHead: '#D5DBE5',
		hero: '#161B22',
		onHero: '#FFFFFF',
		heroDim: '#AEB8C7',
		box: '#5B6676',
		starBg: '#FFF4D6',
		starFg: '#5C3D00',
		starLine: '#8A5A00',
		starEmpty: '#FFFFFF',
		warnBg: '#FFDDB8',
		warnFg: '#6B2E00',
		problem: '#A3201A',
		danger: '#B42318',
		onDanger: '#FFFFFF',
		house: '#4A5565',
		car: '#2456C9',
		cheap: '#2456C9',
		peak: '#B85200',
		onPeak: '#FFFFFF',
		offPeakBg: '#D6E4FF',
		slotBg: '#E6EEFF',
		cheapFg: '#0F2F78',
		plugged: '#B07D00',
		binBlue: '#2456C9',
		binGrey: '#6B7586',
		binBrown: '#7A4A1E',
		binPurple: '#6C3FC4',
		cake: '#C2306B',
		flame: '#B86200',
		tree: '#0B7A64',
		rain: '#2456C9',
		wordRight: '#167A3A',
		onWordRight: '#FFFFFF',
		wordPresent: '#F08A24',
		onWordPresent: '#2B1600',
		wordAbsent: '#D5DAE1',
		onWordAbsent: '#3A4350',
		members: {
			blue: { bg: '#D6E4FF', fg: '#0F2F78', solid: '#2456C9', on: '#FFFFFF' },
			orange: { bg: '#FFDDB8', fg: '#6B2E00', solid: '#B85200', on: '#FFFFFF' },
			green: { bg: '#BDEBDD', fg: '#0A4136', solid: '#0B7A64', on: '#FFFFFF' },
			purple: { bg: '#E6D8FA', fg: '#46228A', solid: '#6C3FC4', on: '#FFFFFF' },
			slate: { bg: '#E3E6EB', fg: '#1E2530', solid: '#4A5565', on: '#FFFFFF' },
			pink: { bg: '#FBD9E7', fg: '#6E1640', solid: '#C2306B', on: '#FFFFFF' },
			yellow: { bg: '#FFEFB0', fg: '#5C4300', solid: '#8A6500', on: '#FFFFFF' },
			red: { bg: '#FFD8D4', fg: '#7A1A14', solid: '#C0362C', on: '#FFFFFF' },
			blueberry: { bg: '#DDE1F7', fg: '#1F2A70', solid: '#3F51B5', on: '#FFFFFF' },
			'cherry-blossom': { bg: '#FBDDE8', fg: '#6E0E33', solid: '#D81B60', on: '#FFFFFF' },
			peacock: { bg: '#CCEBFA', fg: '#00405F', solid: '#0277BD', on: '#FFFFFF' },
			pistachio: { bg: '#DCEDC8', fg: '#28440F', solid: '#4E7F22', on: '#FFFFFF' },
			tangerine: { bg: '#FFDCCF', fg: '#6B1F00', solid: '#CC3F10', on: '#FFFFFF' }
		}
	},
	// From the dark mockup (B · Lanes by person): dimmer, so it's easy on the eyes in a dark kitchen.
	evening: {
		bg: '#0E1116',
		card: '#171C24',
		ink: '#F2F4F8',
		onInk: '#0E1116',
		dim: '#A6B0BF',
		line: '#3A4553',
		soft: '#212A36',
		flash: '#4A3B0C',
		segment: '#1F2630',
		selected: '#3A4553',
		past: '#12161C',
		pastHead: '#1A2029',
		hero: '#263041',
		onHero: '#F2F4F8',
		heroDim: '#B4BECC',
		box: '#8A94A3',
		starBg: '#3A2E0A',
		starFg: '#FFD98A',
		starLine: '#F5B400',
		starEmpty: 'transparent',
		warnBg: '#4A2A0E',
		warnFg: '#FFD8B0',
		problem: '#FF9C94',
		danger: '#C4362C',
		onDanger: '#FFFFFF',
		house: '#A6B0BF',
		car: '#7FA8FF',
		cheap: '#7FA8FF',
		peak: '#FFA85C',
		onPeak: '#0E1116',
		offPeakBg: '#1C2B52',
		slotBg: '#1A2438',
		cheapFg: '#C4D6FF',
		plugged: '#F5B400',
		binBlue: '#7FA8FF',
		binGrey: '#A6B0BF',
		binBrown: '#9A7254',
		binPurple: '#B99BFF',
		cake: '#FF85B4',
		flame: '#FFB547',
		tree: '#5ED6B5',
		rain: '#7FA8FF',
		wordRight: '#1C8540',
		onWordRight: '#FFFFFF',
		wordPresent: '#FFA85C',
		onWordPresent: '#3A1800',
		wordAbsent: '#3A4553',
		onWordAbsent: '#DCE1EA',
		members: {
			blue: { bg: '#1C2B52', fg: '#C4D6FF', solid: '#7FA8FF', on: '#0B1A3F' },
			orange: { bg: '#4A2A0E', fg: '#FFD8B0', solid: '#FFA85C', on: '#3A1800' },
			green: { bg: '#0F3B31', fg: '#A9EEDA', solid: '#5ED6B5', on: '#04281F' },
			purple: { bg: '#33235F', fg: '#E0D2FF', solid: '#B99BFF', on: '#24104D' },
			slate: { bg: '#2A313C', fg: '#DCE1EA', solid: '#A6B0BF', on: '#0E1116' },
			pink: { bg: '#4A1830', fg: '#FFD0E3', solid: '#FF85B4', on: '#3A0A20' },
			yellow: { bg: '#3D3208', fg: '#FFE9A3', solid: '#F5C842', on: '#2E2400' },
			red: { bg: '#4A1714', fg: '#FFD0CC', solid: '#FF8A80', on: '#3A0805' },
			blueberry: { bg: '#232A55', fg: '#D0D6FF', solid: '#8C9EFF', on: '#121A4A' },
			'cherry-blossom': { bg: '#4D1428', fg: '#FFD0E0', solid: '#FF6FA0', on: '#3D0718' },
			peacock: { bg: '#0B3448', fg: '#BDE8FF', solid: '#4FC3F7', on: '#002A3D' },
			pistachio: { bg: '#253A12', fg: '#D4EDB8', solid: '#9CCC65', on: '#1A2E06' },
			tangerine: { bg: '#4D200F', fg: '#FFD4C2', solid: '#FF8A65', on: '#3D1100' }
		}
	}
};

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The palette as CSS custom properties, for a `style` attribute: `--bg: …; --blue-solid: …`. */
export function cssVariables(palette: Palette): string {
	const { members, ...rest } = palette;
	const vars = Object.entries(rest).map(([name, value]) => `--${kebab(name)}: ${value}`);
	for (const [colour, c] of Object.entries(members)) {
		for (const [part, value] of Object.entries(c)) vars.push(`--${colour}-${part}: ${value}`);
	}
	return vars.join('; ');
}
