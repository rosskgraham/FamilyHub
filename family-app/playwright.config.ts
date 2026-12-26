import { defineConfig, devices } from '@playwright/test';

// The family app built and served on its own, with a pretend backend at API_URL that each test plays through
// page.route (e2e/backend.ts), so nothing reaches the real backend or the Household's lists.
const PORT = 4180;
export const API_URL = 'http://api.e2e.test';

export default defineConfig({
	testDir: 'e2e',
	forbidOnly: !!process.env.CI,
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: {
		...devices['Pixel 7'],
		baseURL: `http://localhost:${PORT}`,
		locale: 'en-GB',
		timezoneId: 'Europe/London',
		// The service worker would answer for the app's files, out of page.route's sight.
		serviceWorkers: 'block'
	},
	webServer: {
		command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
		port: PORT,
		reuseExistingServer: false,
		timeout: 180_000,
		// Sample settings only, whatever is in family-app/.env.
		env: {
			FAMILYHUB_COMMIT: '2b82687c0ffee0123456789abcdef0123456789a',
			VITE_FAMILYHUB_ENTRA_TENANT_ID: 'e2e-tenant',
			VITE_FAMILYHUB_ENTRA_SUBDOMAIN: 'e2e',
			VITE_FAMILYHUB_APP_CLIENT_ID: 'e2e-client',
			VITE_FAMILYHUB_API_URL: API_URL
		}
	}
});
