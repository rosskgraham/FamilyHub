import { error, json } from '@sveltejs/kit';
import { sendClimate } from '#lib/server/energy/index.ts';
import type { RequestHandler } from './$types';

// Pre-heating, from the Car page's Climate tile (AB#220, ADR 0022): start or stop the car's air conditioning, and
// nothing else. The answer says what the Hub asked; the tile then shows the car's own report as it comes.
export const POST: RequestHandler = async ({ request }) => {
	const command = ((await request.json().catch(() => null)) as { command?: unknown } | null)?.command;
	if (command !== 'start' && command !== 'stop') error(400, 'The command must be start or stop');
	const answer = await sendClimate(command);
	// Sample data, or no Škoda key: nothing to send it to.
	if (!answer) error(404, 'The car isn’t set up');
	if (answer.kind === 'not-allowed')
		error(409, answer.why === 'low' ? 'Battery under 20%, so plug it in to heat' : 'The battery isn’t known');
	return json(answer.ask);
};
