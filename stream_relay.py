#!/usr/bin/env python3
"""
NoiseWatch Evidence Recorder — Local Go Live RTMP/RTMPS Relay Server

Bridges the browser's live HTML5 <canvas> + microphone MediaRecorder stream
(sent over local WebSocket ws://127.0.0.1:8766) to FFmpeg, which encodes once
to H.264/AAC FLV and pushes to one or more RTMP/RTMPS platforms simultaneously
(YouTube Live, Instagram Live, X Live, Facebook Live, or custom RTMP).

Stream keys are never printed to stdout/logs.
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import sys
import time
from typing import Any

try:
    import websockets
except ImportError:
    print("ERROR: Missing 'websockets' package. Install with: pip install websockets", file=sys.stderr)
    sys.exit(1)

HOST = os.environ.get("NOISEWATCH_RELAY_HOST", "127.0.0.1")
PORT = int(os.environ.get("NOISEWATCH_RELAY_PORT", "8766"))


def find_ffmpeg() -> str | None:
    return shutil.which("ffmpeg")


def sanitize_rtmp_target(url: str, key: str) -> str | None:
    base = (url or "").strip()
    stream_key = (key or "").strip()
    if not base or not stream_key:
        return None
    if not (base.startswith("rtmp://") or base.startswith("rtmps://")):
        return None
    # Strip characters that could break FFmpeg tee syntax
    for bad in ("|", "[", "]", "\n", "\r"):
        if bad in base or bad in stream_key:
            return None
    if not base.endswith("/"):
        base += "/"
    return f"{base}{stream_key}"


def build_ffmpeg_command(
    ffmpeg_bin: str,
    full_urls: list[str],
    bitrate_kbps: int = 2500,
    fps: int = 30,
) -> list[str]:
    bitrate = max(800, min(8000, int(bitrate_kbps)))
    maxrate = int(bitrate * 1.15)
    bufsize = bitrate * 2
    gop = max(30, int(fps) * 2)

    cmd = [
        ffmpeg_bin,
        "-hide_banner",
        "-loglevel", "warning",
        "-fflags", "+genpts",
        "-i", "pipe:0",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-tune", "zerolatency",
        "-pix_fmt", "yuv420p",
        "-r", str(int(fps)),
        "-g", str(gop),
        "-keyint_min", str(gop),
        "-b:v", f"{bitrate}k",
        "-maxrate", f"{maxrate}k",
        "-bufsize", f"{bufsize}k",
        "-c:a", "aac",
        "-b:a", "128k",
        "-ar", "44100",
        "-ac", "2",
    ]

    if len(full_urls) == 1:
        cmd.extend(["-f", "flv", full_urls[0]])
    else:
        # Single encode fanned out to all destinations using FFmpeg tee muxer
        tee_outputs = "|".join(f"[f=flv:onfail=ignore]{u}" for u in full_urls)
        cmd.extend(["-f", "tee", "-map", "0:v", "-map", "0:a", tee_outputs])

    return cmd


async def send_json(ws: Any, payload: dict[str, Any]) -> None:
    try:
        await ws.send(json.dumps(payload))
    except Exception:
        pass


class StreamSession:
    def __init__(self, ws: Any) -> None:
        self.ws = ws
        self.proc: subprocess.Popen[bytes] | None = None
        self.started_at: float = 0.0
        self.bytes_sent: int = 0
        self.targets_count: int = 0
        self.stderr_task: asyncio.Task[None] | None = None
        self.last_progress_sent: float = 0.0

    def is_running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    async def start(self, config: dict[str, Any]) -> None:
        await self.stop()

        ffmpeg_bin = find_ffmpeg()
        if not ffmpeg_bin:
            await send_json(self.ws, {
                "type": "status",
                "state": "error",
                "ffmpegFound": False,
                "message": "FFmpeg is not installed or not in PATH. Install it (Windows: winget install Gyan.FFmpeg) and restart the relay.",
            })
            return

        raw_targets = config.get("targets") or []
        full_urls: list[str] = []
        platform_names: list[str] = []

        for t in raw_targets:
            if not isinstance(t, dict):
                continue
            url = sanitize_rtmp_target(str(t.get("url", "")), str(t.get("key", "")))
            if url:
                full_urls.append(url)
                platform_names.append(str(t.get("platform", "Custom")))

        if not full_urls:
            await send_json(self.ws, {
                "type": "status",
                "state": "error",
                "ffmpegFound": True,
                "message": "No valid RTMP/RTMPS destinations with stream keys were provided.",
            })
            return

        bitrate_kbps = int(config.get("bitrateKbps") or 2500)
        fps = int(config.get("fps") or 30)
        cmd = build_ffmpeg_command(ffmpeg_bin, full_urls, bitrate_kbps=bitrate_kbps, fps=fps)

        # Log platforms only — never log stream keys or full URLs
        print(f"[relay] Starting stream to {len(full_urls)} target(s): {', '.join(platform_names)} @ {bitrate_kbps} kbps")

        try:
            self.proc = subprocess.Popen(
                cmd,
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                bufsize=0,
            )
        except Exception as exc:
            self.proc = None
            await send_json(self.ws, {
                "type": "status",
                "state": "error",
                "ffmpegFound": True,
                "message": f"Failed to launch FFmpeg: {exc}",
            })
            return

        self.started_at = time.monotonic()
        self.bytes_sent = 0
        self.targets_count = len(full_urls)
        self.last_progress_sent = self.started_at
        self.stderr_task = asyncio.create_task(self._watch_stderr(self.proc))

        await send_json(self.ws, {
            "type": "status",
            "state": "live",
            "ffmpegFound": True,
            "targetsCount": self.targets_count,
            "platforms": platform_names,
            "message": f"Streaming live to {', '.join(platform_names)}",
        })

    async def _watch_stderr(self, proc: subprocess.Popen[bytes]) -> None:
        loop = asyncio.get_running_loop()
        assert proc.stderr is not None
        lines: list[str] = []
        while True:
            chunk = await loop.run_in_executor(None, proc.stderr.readline)
            if not chunk:
                break
            text = chunk.decode("utf-8", errors="replace").strip()
            if not text:
                continue
            # Redact anything that looks like an RTMP URL/key just in case
            if "rtmp://" in text or "rtmps://" in text:
                text = "[RTMP target error — verify server URL and stream key]"
            lines.append(text)
            if len(lines) > 12:
                lines.pop(0)
            print(f"[ffmpeg] {text}")

        rc = proc.wait()
        if self.proc is proc and rc != 0:
            last_err = lines[-1] if lines else f"FFmpeg exited with code {rc}"
            self.proc = None
            await send_json(self.ws, {
                "type": "status",
                "state": "error",
                "ffmpegFound": True,
                "message": f"Stream ended: {last_err}",
            })

    async def write_chunk(self, data: bytes) -> None:
        if not self.is_running() or self.proc is None or self.proc.stdin is None:
            return
        loop = asyncio.get_running_loop()
        try:
            await loop.run_in_executor(None, self._sync_write, data)
            self.bytes_sent += len(data)
            now = time.monotonic()
            if now - self.last_progress_sent >= 1.5:
                self.last_progress_sent = now
                await send_json(self.ws, {
                    "type": "stats",
                    "bytesSent": self.bytes_sent,
                    "uptimeSec": int(now - self.started_at),
                    "targetsCount": self.targets_count,
                })
        except (BrokenPipeError, OSError):
            await self.stop(reason="FFmpeg closed input pipe.")

    def _sync_write(self, data: bytes) -> None:
        if self.proc and self.proc.stdin:
            self.proc.stdin.write(data)
            self.proc.stdin.flush()

    async def stop(self, reason: str = "") -> None:
        proc = self.proc
        self.proc = None
        if proc is not None:
            print("[relay] Stopping stream...")
            try:
                if proc.stdin:
                    proc.stdin.close()
            except Exception:
                pass
            try:
                proc.terminate()
                loop = asyncio.get_running_loop()
                await asyncio.wait_for(loop.run_in_executor(None, proc.wait), timeout=3.0)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass
        if self.stderr_task and not self.stderr_task.done():
            self.stderr_task.cancel()
        self.stderr_task = None
        if reason:
            await send_json(self.ws, {
                "type": "status",
                "state": "stopped",
                "ffmpegFound": find_ffmpeg() is not None,
                "message": reason,
            })


async def handle_client(ws: Any) -> None:
    session = StreamSession(ws)
    ffmpeg_path = find_ffmpeg()
    await send_json(ws, {
        "type": "hello",
        "relayVersion": "1.0",
        "ffmpegFound": ffmpeg_path is not None,
        "message": (
            "Relay connected — FFmpeg ready."
            if ffmpeg_path
            else "Relay connected — FFmpeg not found in PATH."
        ),
    })

    try:
        async for message in ws:
            if isinstance(message, bytes):
                await session.write_chunk(message)
            else:
                try:
                    payload = json.loads(message)
                except json.JSONDecodeError:
                    continue
                msg_type = payload.get("type")
                if msg_type == "ping":
                    await send_json(ws, {
                        "type": "hello",
                        "relayVersion": "1.0",
                        "ffmpegFound": find_ffmpeg() is not None,
                    })
                elif msg_type == "start":
                    await session.start(payload)
                elif msg_type == "stop":
                    await session.stop(reason="Live stream stopped.")
    except websockets.ConnectionClosed:
        pass
    finally:
        await session.stop()


async def main() -> None:
    ffmpeg_path = find_ffmpeg()
    print("============================================================")
    print("NoiseWatch Evidence Recorder — Go Live RTMP/RTMPS Relay")
    print(f"Listening on: ws://{HOST}:{PORT}")
    print(f"FFmpeg:       {ffmpeg_path if ffmpeg_path else 'NOT FOUND (install: winget install Gyan.FFmpeg)'}")
    print("============================================================")

    async with websockets.serve(handle_client, HOST, PORT, max_size=8 * 1024 * 1024):
        await asyncio.Future()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[relay] Shutting down.")
