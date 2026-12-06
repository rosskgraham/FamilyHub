// The wall shows the Shopping list while someone adds by voice (AB#164). The backend tells the Hub when a conversation
// with the Alexa skill starts and ends; the layout goes to /shopping on started and back after ended. What it does, as
// functions the layout calls, so it can be unit tested.

/** How long after "ended" the screen goes back, so the last item is seen. */
export const RETURN_AFTER_ENDED_MS = 10_000;

/** What the event stream says: a list changed, or a conversation started or ended. */
export type Change = { list: string | null } | { alexa: 'started' | 'ended' };

export function parseChange(data: string): Change {
	try {
		const message = JSON.parse(data) as { list?: unknown; alexa?: unknown };
		if (message.alexa === 'started' || message.alexa === 'ended') return { alexa: message.alexa };
		return { list: typeof message.list === 'string' ? message.list : null };
	} catch {
		return { list: null };
	}
}

/** A conversation in progress: where the screen was, to go back to, and when it began. */
export interface Conversation {
	from: string;
	startedAt: Date;
}

/**
 * The conversation after a "started". It keeps where it began, unless someone touched the wall since: they are using it
 * now, so this one starts afresh from wherever they are.
 */
export function nextConversation(
	current: Conversation | null,
	now: Date,
	here: string,
	lastTouch: Date | null
): Conversation {
	if (current && !(lastTouch && lastTouch >= current.startedAt)) return current;
	return { from: here, startedAt: now };
}

/** Where to go back to after a conversation, or null to stay: it was touched, or has moved on from Shopping. */
export function returnTarget(conversation: Conversation | null, path: string, lastTouch: Date | null): string | null {
	if (!conversation || path !== '/shopping') return null;
	if (lastTouch && lastTouch >= conversation.startedAt) return null;
	return conversation.from.split('?')[0] === '/shopping' ? null : conversation.from;
}
