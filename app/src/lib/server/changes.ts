// Tells the screen a list has changed on a phone, through /api/changes, so it loads it again at once rather than at
// the next minute. It also tells it when someone starts or ends a conversation with the Alexa skill (AB#164).
type Listener = (list: string) => void;

const listeners = new Set<Listener>();

/** Returns a function that stops listening. */
export function onListChanged(listener: Listener): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function announceListChanged(list: string): void {
	for (const listener of listeners) listener(list);
}

type AlexaListener = (state: 'started' | 'ended') => void;

const alexaListeners = new Set<AlexaListener>();

/** Returns a function that stops listening. */
export function onAlexa(listener: AlexaListener): () => void {
	alexaListeners.add(listener);
	return () => alexaListeners.delete(listener);
}

export function announceAlexa(state: 'started' | 'ended'): void {
	for (const listener of alexaListeners) listener(state);
}
