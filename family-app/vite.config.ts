import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { versionName } from './src/lib/version.ts';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true)
			},
			// Static files for Azure Static Web Apps' free tier (ADR 0010). There's no server: it's a single-page app,
			// and every path that isn't a file gets index.html (see static/staticwebapp.config.json).
			adapter: adapter({ fallback: 'index.html' }),
			// Files from the root, not relative to the page, as index.html is served for every path, /auth/done included
			// (AB#94).
			paths: { relative: false },
			// When it was built and the commit, which only the pipeline sets: the circle's menu shows it, and
			// /_app/version.json has the same (AB#155).
			version: { name: versionName(new Date(), process.env.FAMILYHUB_COMMIT) }
		})
	],
	// Vite's CORS adds "Vary: Origin" to every file, which stops the service worker's copies of the scripts matching, so
	// a previewed build wouldn't open with no signal, as the e2e tests check (AB#155).
	preview: { cors: false },
	test: {
		include: ['src/**/*.test.ts']
	}
});
