// The family app as a share target (AB#144): Android lists FamilyHub in its share sheet once the app is installed,
// as the manifest's share_target says (static/manifest.webmanifest). Sharing photos POSTs them to SHARE_ACTION as a
// form, which the service worker answers (src/service-worker/index.ts) with takeShare: it keeps the files in the
// phone's share inbox and sends the app to its Photos page, which takes them from there. Nothing is sent anywhere
// until the page has checked each one and made it smaller.
import type { ShareInbox } from './photo-store.ts';

/** Where a share is POSTed. */
export const SHARE_ACTION = '/share';
/** The form field holding the shared files. */
export const SHARE_FIELD = 'photos';
/** The page the app opens on after a share: the Photos tab. */
export const SHARED_PAGE = '/?share';

/** Keeps a share's files and redirects to the Photos page, which shows them going. */
export async function takeShare(request: Request, inbox: ShareInbox): Promise<Response> {
	try {
		const form = await request.formData();
		const files = form.getAll(SHARE_FIELD).filter((value): value is File => typeof value !== 'string');
		if (files.length) await inbox.keep(files);
	} catch {
		// A share with nothing readable in it: the Photos page opens anyway, with nothing new.
	}
	return Response.redirect(new URL(SHARED_PAGE, request.url).href, 303);
}
