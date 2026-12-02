"""The function app's entry point: the HTTP app, and the daily timer that purges deleted photos (#143)."""

import pytest

import function_app


def test_the_function_app_has_the_http_app_and_a_daily_photo_purge() -> None:
    functions = {f.get_function_name(): f for f in function_app.app.get_functions()}

    purge = functions["purge_photos"]
    [trigger] = [b for b in purge.get_bindings() if b.type == "timerTrigger"]
    # Every day at 03:30 UTC.
    assert trigger.schedule == "0 30 3 * * *"


def test_the_timer_purges_with_the_app_settings(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    calls: list[object] = []
    monkeypatch.setattr(function_app, "purge_deleted_photos", lambda **_: calls.append("purged") or 0)
    monkeypatch.setattr(function_app, "sweep_orphan_uploads", lambda **_: 0)

    function_app.purge_photos(None)

    assert calls == ["purged"]


def test_the_timer_sweeps_after_the_purge_and_logs_how_many(monkeypatch, caplog) -> None:  # type: ignore[no-untyped-def]
    calls: list[str] = []
    monkeypatch.setattr(function_app, "purge_deleted_photos", lambda **_: calls.append("purged") or 0)
    monkeypatch.setattr(function_app, "sweep_orphan_uploads", lambda **_: calls.append("swept") or 3)

    with caplog.at_level("INFO"):
        function_app.purge_photos(None)

    assert calls == ["purged", "swept"]
    assert "Swept 3 uploads" in caplog.text


def test_the_sweep_still_runs_if_the_purge_fails(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    calls: list[str] = []

    def failing(**_: object) -> int:
        raise RuntimeError("Cosmos DB is down")

    monkeypatch.setattr(function_app, "purge_deleted_photos", failing)
    monkeypatch.setattr(function_app, "sweep_orphan_uploads", lambda **_: calls.append("swept") or 0)

    with pytest.raises(RuntimeError):  # the run still shows as failed
        function_app.purge_photos(None)

    assert calls == ["swept"]


def test_the_timer_binding_is_annotated_with_a_plain_type() -> None:
    # The Functions worker refuses to index a binding annotated with anything but a class ("invalid non-type
    # annotation", such as TimerRequest | None), and then loads no functions at all, so the whole API 404s.
    import inspect

    import azure.functions as func

    user_function = function_app.purge_photos._function.get_user_function()
    assert inspect.signature(user_function).parameters["timer"].annotation is func.TimerRequest
