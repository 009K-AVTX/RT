"""File transfer, remote terminal and system information."""

from __future__ import annotations

import asyncio
import base64
import os
import platform
import socket
import string
import subprocess
import sys
import threading
from pathlib import Path
from typing import Awaitable, Callable

import psutil

CHUNK = 256 * 1024
IS_WINDOWS = sys.platform == "win32"

Send = Callable[[dict], Awaitable[None]]


# ------------------------------------------------------------------ system info --------

def system_info(version: str) -> dict:
    vm = psutil.virtual_memory()
    try:
        boot = int(psutil.boot_time())
    except Exception:
        boot = 0
    disks = []
    for p in psutil.disk_partitions(all=False):
        try:
            u = psutil.disk_usage(p.mountpoint)
            disks.append({"mount": p.mountpoint, "total": u.total, "used": u.used})
        except Exception:
            continue
    ips = []
    for name, addrs in psutil.net_if_addrs().items():
        for a in addrs:
            if a.family == socket.AF_INET and not a.address.startswith("127."):
                ips.append(a.address)
    try:
        user = os.getlogin()
    except Exception:
        user = os.environ.get("USERNAME") or os.environ.get("USER", "")
    return {
        "hostname": socket.gethostname(),
        "os": f"{platform.system()} {platform.release()}",
        "os_version": platform.version(),
        "arch": platform.machine(),
        "cpu": platform.processor() or platform.machine(),
        "cpu_count": psutil.cpu_count(),
        "ram_total": vm.total,
        "user": user,
        "boot_time": boot,
        "disks": disks[:10],
        "local_ips": ips[:10],
        "agent_version": version,
    }


def live_stats() -> dict:
    vm = psutil.virtual_memory()
    return {"cpu_percent": psutil.cpu_percent(interval=None), "ram_used": vm.used, "ram_total": vm.total}


# ------------------------------------------------------------------ files --------------

def _roots() -> list[str]:
    if IS_WINDOWS:
        return [f"{d}:\\" for d in string.ascii_uppercase if os.path.exists(f"{d}:\\")]
    return ["/"]


def list_dir(path: str) -> dict:
    p = Path(path).expanduser() if path else Path.home()
    p = p.resolve()
    entries = []
    with os.scandir(p) as it:
        for e in it:
            try:
                st = e.stat(follow_symlinks=False)
                is_dir = e.is_dir()
            except OSError:
                continue
            entries.append({"name": e.name, "dir": is_dir, "size": 0 if is_dir else st.st_size, "mtime": int(st.st_mtime)})
    entries.sort(key=lambda x: (not x["dir"], x["name"].lower()))
    parent = str(p.parent) if p.parent != p else None
    return {"path": str(p), "parent": parent, "entries": entries[:5000], "roots": _roots(), "home": str(Path.home())}


async def send_file(path: str, req: str, send: Send) -> None:
    p = Path(path).expanduser().resolve()
    size = p.stat().st_size
    await send({"type": "fs_download_begin", "req": req, "name": p.name, "size": size})
    seq = 0
    with open(p, "rb") as f:
        while True:
            data = await asyncio.to_thread(f.read, CHUNK)
            if not data:
                break
            await send({"type": "fs_chunk", "req": req, "seq": seq, "data": base64.b64encode(data).decode()})
            seq += 1
    await send({"type": "fs_download_end", "req": req})


class Uploads:
    """Files the technician sends to this computer. Never overwrites an existing file."""

    def __init__(self) -> None:
        self.open: dict[str, tuple[object, Path]] = {}

    def begin(self, req: str, directory: str, name: str) -> Path:
        safe = Path(name).name or "upload.bin"
        target_dir = Path(directory).expanduser().resolve() if directory else Path.home() / "Downloads"
        target_dir.mkdir(parents=True, exist_ok=True)
        target = target_dir / safe
        n = 1
        while target.exists():
            target = target_dir / f"{Path(safe).stem} ({n}){Path(safe).suffix}"
            n += 1
        self.open[req] = (open(target, "wb"), target)
        return target

    def chunk(self, req: str, data_b64: str) -> None:
        f, _ = self.open[req]
        f.write(base64.b64decode(data_b64))  # type: ignore[attr-defined]

    def end(self, req: str) -> Path:
        f, target = self.open.pop(req)
        f.close()  # type: ignore[attr-defined]
        return target

    def abort_all(self) -> None:
        for f, target in self.open.values():
            try:
                f.close()  # type: ignore[attr-defined]
                target.unlink(missing_ok=True)
            except Exception:
                pass
        self.open.clear()


# ------------------------------------------------------------------ terminal -----------

class Terminal:
    """A shell for the technician. PTY on macOS/Linux; PowerShell with pipes on Windows."""

    def __init__(self, term_id: str, op: str, loop: asyncio.AbstractEventLoop, send: Send) -> None:
        self.term_id, self.op, self.loop, self.send = term_id, op, loop, send
        self.proc: subprocess.Popen | None = None
        self.fd: int | None = None
        self.line = ""

    def _emit(self, data: bytes) -> None:
        msg = {"type": "term_output", "term": self.term_id, "op": self.op, "data": data.decode("utf-8", "replace")}
        asyncio.run_coroutine_threadsafe(self.send(msg), self.loop)

    def _exited(self) -> None:
        asyncio.run_coroutine_threadsafe(
            self.send({"type": "term_exit", "term": self.term_id, "op": self.op}), self.loop)

    def start(self, cols: int, rows: int) -> None:
        if IS_WINDOWS:
            self.proc = subprocess.Popen(
                # "-Command -" reads commands from the pipe; UTF-8 output keeps accents intact.
                ["powershell.exe", "-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "-"],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            threading.Thread(target=self._read_pipe, daemon=True).start()
            self.proc.stdin.write(b"[Console]::OutputEncoding = [Text.Encoding]::UTF8; Write-Host ('PS ' + (Get-Location).Path)\n")
            self.proc.stdin.flush()
        else:
            import pty

            pid, fd = pty.fork()
            if pid == 0:
                shell = os.environ.get("SHELL", "/bin/bash")
                os.execvpe(shell, [shell, "-l"], {**os.environ, "TERM": "xterm-256color"})
            self.fd = fd
            self.pid = pid
            self.resize(cols, rows)
            threading.Thread(target=self._read_pty, daemon=True).start()

    def _read_pipe(self) -> None:
        assert self.proc and self.proc.stdout
        while True:
            data = self.proc.stdout.read1(4096) if hasattr(self.proc.stdout, "read1") else self.proc.stdout.read(1)
            if not data:
                break
            # Pipes give bare \n; xterm.js needs \r\n.
            self._emit(data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"))
        self._exited()

    def _read_pty(self) -> None:
        while True:
            try:
                data = os.read(self.fd, 4096)  # type: ignore[arg-type]
            except OSError:
                break
            if not data:
                break
            self._emit(data)
        self._exited()

    def write(self, data: str) -> None:
        if self.fd is not None:
            os.write(self.fd, data.encode())
        elif self.proc and self.proc.stdin:
            # No PTY on Windows: PowerShell reads whole lines from the pipe, so edit the
            # line here (echo + backspace) and send it on Enter.
            for ch in data:
                if ch in ("\r", "\n"):
                    self._emit(b"\r\n")
                    self.proc.stdin.write((self.line + "\n").encode("utf-8"))
                    self.proc.stdin.flush()
                    self.line = ""
                elif ch in ("\x7f", "\b"):
                    if self.line:
                        self.line = self.line[:-1]
                        self._emit(b"\b \b")
                elif ch == "\x03":  # Ctrl+C: drop the current line
                    self.line = ""
                    self._emit(b"^C\r\n")
                elif ch >= " ":
                    self.line += ch
                    self._emit(ch.encode("utf-8"))

    def resize(self, cols: int, rows: int) -> None:
        if self.fd is None:
            return
        import fcntl
        import struct
        import termios

        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def close(self) -> None:
        try:
            if self.fd is not None:
                # Stop the shell first: that ends the reader thread's os.read(). On macOS,
                # closing a PTY while another thread is reading it can block forever, so
                # the close also runs on a throwaway thread and never holds up shutdown.
                fd, self.fd = self.fd, None
                try:
                    os.kill(self.pid, 9)
                    os.waitpid(self.pid, 0)
                except (ProcessLookupError, ChildProcessError):
                    pass
                closer = threading.Thread(target=os.close, args=(fd,), daemon=True)
                closer.start()
                closer.join(1)
            elif self.proc:
                self.proc.kill()
        except Exception:
            pass
