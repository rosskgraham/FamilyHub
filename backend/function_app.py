"""The Azure Functions entry point. AsgiFunctionApp hands every HTTP request to the FastAPI app, which does
its own routing and sign-in checks, so the function itself is anonymous (ADR 0011). A daily timer purges the
photos deleted more than 30 days ago (#143, ADR 0019)."""

import logging

import azure.functions as func

from familyhub_api.live import WebPubSubLive
from familyhub_api.main import app as fastapi_app
from familyhub_api.main import purge_deleted_photos, sweep_orphan_uploads

app = func.AsgiFunctionApp(app=fastapi_app, http_auth_level=func.AuthLevel.ANONYMOUS)


# Every day at 03:30 UTC, when nobody's adding photos.
@app.timer_trigger(schedule="0 30 3 * * *", arg_name="timer", run_on_startup=False, use_monitor=True)
def purge_photos(timer: func.TimerRequest) -> None:
    purge_failure: Exception | None = None
    try:
        purged = purge_deleted_photos(live=WebPubSubLive.from_environment())
        logging.info("Purged %s photos deleted more than 30 days ago.", purged)
    except Exception as error:
        logging.exception("The photos purge failed.")
        purge_failure = error
    # After the purge, and even if it failed: they don't depend on each other.
    swept = sweep_orphan_uploads()
    logging.info("Swept %s uploads that never reached the photos log.", swept)
    if purge_failure is not None:
        raise purge_failure
