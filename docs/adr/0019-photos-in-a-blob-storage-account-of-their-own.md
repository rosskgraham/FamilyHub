# Photos are in a Blob storage account of their own, uploaded straight from phones with user-delegation SAS

The Household's photos (Feature #16) come from their phones, through the family app, and are shown on the wall. Google's rule since March 2025, that an app may read only photos it uploaded or that someone picks in Google's Picker, rules out following a Google Photos album. The Pi takes no inbound connections (ADR 0002), so photos go through the backend (ADR 0010). They're kept in Azure Blob storage, in a storage account of their own, `stfhphotos<suffix>`, one blob per photo in its `photos` container. Phones upload each photo straight to it, and the Hub downloads each one to keep a copy on its data partition, reaching out as it always does (ADR 0002). Neither ever holds a credential for the account: each gets a URL with a short-lived user-delegation SAS from the API, signed with a user delegation key that the function app's managed identity asks the account for.

- **Phones upload straight to Blob storage.** `POST /photos/uploads` answers a URL that can create that one blob, `<photo id>.jpg`, and nothing else (`sp=c`), for 15 minutes. The photo's bytes never pass through the function app, so its 512 MB instance and its free grant (ADR 0011) aren't spent on them. Create only means the URL can't overwrite a photo once it's there, read it, or touch any other blob.
- **Reads are by SAS too.** `GET /photos?after=n` gives each photo that isn't deleted with a URL that can read it (`sp=r`) for an hour. The Hub downloads it once and keeps its copy.
- **A user delegation SAS works with shared key off.** Every FamilyHub storage account has `allowSharedKeyAccess: false`, so no account key exists to leak. Microsoft's "Prevent Shared Key authorization" page says a user delegation SAS, for Blob storage only, is still permitted with shared key off; an account or service SAS isn't (checked 1 December 2026). A user delegation key lasts at most 7 days; the API asks for one lasting a day and asks again when it has under 2 hours left. Asking for one needs `generateUserDelegationKey`, which Storage Blob Data Contributor includes. The function app has that role on the photos account alone.
- **An account of its own, not a container on the function app's.** The Functions host has Storage Blob Data Owner on its own account, and its state is there. On a separate account, the photos' CORS (PUT from the family app's address and `http://localhost:5173`) and their costs stay apart, and the function app's role on photos is only Contributor. An account costs nothing by itself.
- **Records follow the Meals pattern (ADR 0017).** Each photo is a document in the `photos` partition of Cosmos DB's `lists` container: its id (made on the phone), the SHA-256 of the original, the date taken, width and height, who added it and when, and when it was deleted. Changes are add, delete and restore operations with ids made on the device, logged with sequence numbers, caught up with `after=n`, and announced through Web PubSub. Cosmos DB stays on its free tier.
- **Only JPEG display copies.** The phone makes a 1920 px JPEG copy, without EXIF or GPS, and uploads that, never the original. The add operation checks the blob is there, at most 3 MB, and starts with JPEG's magic bytes; otherwise it deletes the blob and refuses. The phone converts PNG and WebP to JPEG, so the backend refuses them too.
- **Duplicates are caught by the original's SHA-256.** The phone sends the SHA-256 of the original file, not of its copy, so the same photo shared twice is caught though no two copies are the same. One matching a photo that isn't deleted is a 409 with that photo's id; one matching a deleted photo restores it instead. The server can only compare the hash, not check it.
- **Deleted photos go after 30 days.** A deleted photo can be restored until a daily timer, at 03:30 UTC, removes its blob and marks it purged, 30 days after it was deleted. No Event Grid or blob trigger: the phone says add once its upload is done, so nothing runs all the time.

## Cost, approved by Ross on 1 December 2026

The photos account is billable, which ADR 0008 says needs Ross's approval. He approved it on 1 December 2026:

- UK South Hot LRS: about £0.0146 a GB a month, writes about £0.045 per 10,000, reads about £0.0036 per 10,000, and the first 100 GB a month out free. At about 0.5 MB a photo, that's under 1p a month per 1,000 photos.
- **Capped at 5,000 photos**, about 2.5 GB, about 4p a month: the API refuses an upload once there are 5,000 photos not purged, a deleted photo counting until it's purged.
- The existing £5 a month Cost Management budget alert stays as the backstop.

## Considered Options

- **Uploads through the API:** one less thing to sign, but every photo's bytes through the function app, slower, and spending its free grant on copying.
- **Google Photos:** the Household's photos are already there, but since March 2025 an app can only read what it uploaded or what someone picks each time in Google's Picker.
- **An account SAS or service SAS:** simpler to sign, but both need the account key, and shared key is off on every FamilyHub account.
- **A container on the function app's storage account:** no new resource, but the host's Owner role and its state beside the Household's photos, and CORS for phones on the account the host relies on.
- **Event Grid or a blob trigger to notice uploads:** no add call, but one more resource and something running on every write, when the phone already knows when it's done.
- **The originals:** the best copy kept, but several times the storage and the cost, and the wall needs no more than 1920 px.
