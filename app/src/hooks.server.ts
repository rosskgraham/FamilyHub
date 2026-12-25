import type { ServerInit } from '@sveltejs/kit/hooks';
import { checkBackendSignIn } from '#lib/server/backend/index.ts';
import { startVersionReport } from '#lib/server/backend/version.ts';
import { startLiveUpdates } from '#lib/server/backend/live.ts';
import { meals, onMealsMessage } from '#lib/server/meals/index.ts';
import { onPhotosConnected, onPhotosMessage, photos } from '#lib/server/photos/index.ts';
import { onLiveConnected, onLiveMessage } from '#lib/server/shopping/index.ts';
import { onTodosConnected, onTodosMessage } from '#lib/server/todos/index.ts';
import { announceAlexa } from '#lib/server/changes.ts';
import { startBackups } from '#lib/server/backup/index.ts';
import { sendWaitingIdeas, startIdeaChecks } from '#lib/server/ideas/index.ts';
import { importOldFiles } from '#lib/server/import-files.ts';
import { startTemperatureWatch } from '#lib/server/pi-temperature.ts';
import { startScreenWatch } from '#lib/server/screen-asks.ts';
import { markStarted } from '#lib/server/started.ts';

export const init: ServerInit = () => {
	markStarted();
	// Logs when the screen stops asking for data, counting from now (AB#78).
	startScreenWatch();
	// Before anything reads the Household: the old files, once (ADR 0012).
	importOldFiles();
	startBackups();
	startTemperatureWatch();
	void checkBackendSignIn();
	// Tells the backend which release this is, so it can be checked from outside the house (AB#188).
	void startVersionReport();
	// Sends ideas that waited, and reads where each is, every 15 minutes outside Sleep hours (AB#116).
	startIdeaChecks();
	// The Hub's copy of every photo: catches up now, and whenever one's due (AB#145).
	photos.start();
	startLiveUpdates({
		onMessage: (list) =>
			Promise.all([onLiveMessage(list), onMealsMessage(list), onTodosMessage(list), onPhotosMessage(list)]).catch((e) =>
				console.error(`Live update for ${list} failed:`, e instanceof Error ? e.message : e)
			),
		// The wall shows the Shopping list while someone adds by voice (AB#164).
		onAlexa: announceAlexa,
		onConnected: () => {
			onLiveConnected();
			// And To-dos (AB#121).
			onTodosConnected();
			// Meals changed at the Hub while the internet was out go now too (AB#98).
			meals
				.sendWaiting()
				.catch((e) => console.error('Meals: couldn’t send what was waiting:', e instanceof Error ? e.message : e));
			// And ideas (AB#116), and photos deleted or restored at the wall (AB#145).
			sendWaitingIdeas();
			onPhotosConnected();
		}
	});
};
