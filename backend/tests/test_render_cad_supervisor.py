"""Isolated contract tests for the embedded CAD worker supervisor.

No subprocess, Redis, database, network or CAD conversion is started.
"""
import asyncio
import importlib.util
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

# Load the supervisor module without importing app.workers.__init__, which
# imports the real task runtime and is deliberately outside this unit test.
module_path = Path(__file__).resolve().parents[1] / "app" / "workers" / "render_cad.py"
spec = importlib.util.spec_from_file_location("render_cad_contract", module_path)
render_cad = importlib.util.module_from_spec(spec)
spec.loader.exec_module(render_cad)


class FakeApp:
    def __init__(self):
        self.handlers = {}
        self.state = Mock()

    def on_event(self, event):
        def register(fn):
            self.handlers[event] = fn
            return fn
        return register


class RenderCadRegistrationTest(unittest.IsolatedAsyncioTestCase):
    async def test_requires_render_web_redis_and_opt_in(self):
        for env in (
            {},
            {"RENDER_SERVICE_TYPE": "worker", "REDIS_URL": "redis://mock"},
            {"RENDER_SERVICE_TYPE": "web"},
            {"RENDER_SERVICE_TYPE": "web", "REDIS_URL": "redis://mock", "STELL_EMBEDDED_CAD": "0"},
        ):
            with self.subTest(env=env), patch.dict(os.environ, env, clear=True):
                app = FakeApp()
                render_cad.register_render_worker(app)
                self.assertEqual(app.handlers, {})

    async def test_register_startup_shutdown_sets_event_and_awaits_task(self):
        env = {"RENDER_SERVICE_TYPE": "web", "REDIS_URL": "redis://mock"}

        async def fake_supervise(stop):
            await stop.wait()

        with patch.dict(os.environ, env, clear=True), patch.object(
            render_cad, "supervise", side_effect=fake_supervise
        ) as supervise:
            app = FakeApp()
            render_cad.register_render_worker(app)
            self.assertEqual(set(app.handlers), {"startup", "shutdown"})
            await app.handlers["startup"]()
            self.assertFalse(app.state.cad_stop.is_set())
            await app.handlers["shutdown"]()
            self.assertTrue(app.state.cad_stop.is_set())
            self.assertTrue(app.state.cad_task.done())
            supervise.assert_awaited_once_with(app.state.cad_stop)


class RenderCadSupervisorTest(unittest.IsolatedAsyncioTestCase):
    def process(self, returncode=None):
        return Mock(returncode=returncode, wait=AsyncMock(return_value=0))

    async def test_already_stopped_does_not_spawn(self):
        stop = asyncio.Event()
        stop.set()
        with patch.object(asyncio, "create_subprocess_exec", new_callable=AsyncMock) as spawn:
            await render_cad.supervise(stop)
        spawn.assert_not_awaited()

    async def test_stop_running_worker_terminates_and_waits(self):
        stop = asyncio.Event()
        proc = self.process()

        async def poll_and_stop(awaitable, timeout):
            if timeout == 2:
                stop.set()
            return await awaitable

        with patch.dict(os.environ, {"STELL_EMBEDDED_CAD": "1"}, clear=True), patch.object(asyncio, "create_subprocess_exec", new_callable=AsyncMock,
                          return_value=proc) as spawn, patch.object(
            asyncio, "wait_for", side_effect=poll_and_stop
        ):
            await render_cad.supervise(stop)
        spawn.assert_awaited_once_with(sys.executable, "-m", "app.workers.render_cad",
                                       start_new_session=True)
        proc.terminate.assert_called_once_with()
        proc.wait.assert_awaited_once_with()
        proc.kill.assert_not_called()

    async def test_fallback_registers_only_for_eligible_render_web(self):
        env = {"RENDER_SERVICE_TYPE": "web", "REDIS_URL": "redis://mock",
               "STELL_EMBEDDED_CAD": "fallback"}
        for service, expected in (("web", {"startup", "shutdown"}), ("worker", set())):
            with self.subTest(service=service), patch.dict(
                os.environ, {**env, "RENDER_SERVICE_TYPE": service}, clear=True
            ):
                app = FakeApp()
                render_cad.register_render_worker(app)
                self.assertEqual(set(app.handlers), expected)

    async def test_fallback_uses_demand_subprocess(self):
        stop = asyncio.Event()
        proc = self.process()

        async def spawn_stopping(*args, **kwargs):
            stop.set()
            return proc

        with patch.dict(os.environ, {"STELL_EMBEDDED_CAD": "fallback"}, clear=True), patch.object(
            asyncio, "create_subprocess_exec", new_callable=AsyncMock,
            side_effect=spawn_stopping
        ) as spawn:
            await render_cad.supervise(stop)
        spawn.assert_awaited_once_with(
            sys.executable, "-m", "app.cad_demand", "--fallback", start_new_session=True
        )
        proc.terminate.assert_called_once_with()
        proc.wait.assert_awaited_once_with()
        proc.kill.assert_not_called()

    async def test_termination_timeout_kills_and_reaps(self):
        stop = asyncio.Event()
        proc = self.process()
        proc.wait.side_effect = [asyncio.TimeoutError(), 0]

        async def spawn_stopping(*args, **kwargs):
            stop.set()
            return proc

        with patch.object(asyncio, "create_subprocess_exec", side_effect=spawn_stopping):
            await render_cad.supervise(stop)
        proc.terminate.assert_called_once_with()
        proc.kill.assert_called_once_with()
        self.assertEqual(proc.wait.await_count, 2)

    async def test_exit_and_startup_failure_back_off_before_retry(self):
        for first in ("exit", "startup_failure"):
            with self.subTest(first=first):
                stop = asyncio.Event()
                exited = self.process(returncode=1)
                next_proc = self.process(returncode=0)
                sequence = []

                async def spawn(*args, **kwargs):
                    sequence.append("spawn")
                    if sequence.count("spawn") == 1:
                        if first == "startup_failure":
                            raise OSError("synthetic spawn failure")
                        return exited
                    stop.set()
                    return next_proc

                async def wait(awaitable, timeout):
                    if not stop.is_set():
                        sequence.append(timeout)
                        awaitable.close()
                        raise asyncio.TimeoutError()
                    return await awaitable

                with patch.object(asyncio, "create_subprocess_exec", side_effect=spawn), patch.object(
                    asyncio, "wait_for", side_effect=wait
                ), self.assertLogs(render_cad.log, level="WARNING"):
                    await render_cad.supervise(stop)
                self.assertEqual(sequence, ["spawn", 30, "spawn"])
                exited.terminate.assert_not_called()
                next_proc.terminate.assert_not_called()
