"""RT agent command line.

Attended (one-off support):
    rt-agent --server https://support.example.com --code ABC123
    (a build downloaded from the server knows its address, so just run it and type the code)

Unattended (the computer's owner sets this up once):
    rt-agent --server https://support.example.com --enroll <install token> --install
    rt-agent --run          # what the autostart entry runs at each login
    rt-agent --uninstall
"""

from __future__ import annotations

import argparse
import contextlib
import json
import logging
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib import request as urlrequest
from urllib.error import HTTPError

from . import tools
from . import platform_setup
from .agent import VERSION, Agent
from .ui import ConsoleUI, make_ui

try:
    from ._build import DEFAULT_SERVER  # written by build.py
except ImportError:
    DEFAULT_SERVER = None

_TAG = re.compile(rb"<RT-SERVER>(https?://[^<>\s]{1,300})</RT-SERVER>\s*$")


def embedded_server() -> str | None:
    """Address the server wrote onto the end of this program when it was downloaded,
    so the download works with whatever site it came from (tunnel, VPS) without a rebuild."""
    if not getattr(sys, "frozen", False):
        return None
    try:
        with open(sys.executable, "rb") as f:
            f.seek(0, os.SEEK_END)
            f.seek(max(0, f.tell() - 1024))
            m = _TAG.search(f.read())
    except OSError:
        return None
    return m.group(1).decode() if m else None


def config_path() -> Path:
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config"))
    return base / "RTAgent" / "config.json"


def load_config() -> dict:
    try:
        return json.loads(config_path().read_text())
    except (OSError, ValueError):
        return {}


def save_config(cfg: dict) -> None:
    p = config_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(cfg, indent=2))
    if sys.platform != "win32":
        p.chmod(0o600)


def forget_device() -> None:
    cfg = load_config()
    cfg.pop("device_token", None)
    save_config(cfg)
    remove_autostart()


def _launch_command() -> list[str]:
    if getattr(sys, "frozen", False):  # PyInstaller build
        return [sys.executable, "--run"]
    return [sys.executable, "-m", "rt_agent", "--run"]


def _xml_escape(text: str) -> str:
    return (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace('"', "&quot;"))


def _windows_task_xml(cmd: list[str]) -> str:
    """A Task Scheduler definition that starts the agent at sign-in and restarts it if it
    stops, so an always-connected computer stays reachable across reboots and crashes.

    It is deliberately an ordinary, visible task: it shows in Task Scheduler, runs with the
    signed-in user's normal rights (no elevation, no SYSTEM service), can be stopped, and is
    removed by 'rt-agent --uninstall'. Nothing here hides it or blocks its removal."""
    command = _xml_escape(cmd[0])
    arguments = _xml_escape(subprocess.list2cmdline(cmd[1:]))
    return (
        '<?xml version="1.0" encoding="UTF-16"?>\n'
        '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\n'
        "  <RegistrationInfo><Description>RT remote support agent. Starts at sign-in and "
        "reconnects on its own. Visible here and removable with 'rt-agent --uninstall'."
        "</Description></RegistrationInfo>\n"
        "  <Triggers><LogonTrigger><Enabled>true</Enabled></LogonTrigger></Triggers>\n"
        '  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType>'
        "<RunLevel>LeastPrivilege</RunLevel></Principal></Principals>\n"
        "  <Settings>\n"
        "    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\n"
        "    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>\n"
        "    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>\n"
        "    <AllowHardTerminate>true</AllowHardTerminate>\n"
        "    <StartWhenAvailable>true</StartWhenAvailable>\n"
        "    <AllowStartOnDemand>true</AllowStartOnDemand>\n"
        "    <Enabled>true</Enabled>\n"
        "    <Hidden>false</Hidden>\n"
        "    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\n"
        "    <RestartOnFailure><Interval>PT1M</Interval><Count>99</Count></RestartOnFailure>\n"
        "  </Settings>\n"
        f'  <Actions Context="Author"><Exec><Command>{command}</Command>'
        f"<Arguments>{arguments}</Arguments></Exec></Actions>\n"
        "</Task>\n"
    )


def install_autostart() -> str:
    cmd = _launch_command()
    if sys.platform == "win32":
        import tempfile
        # schtasks /TR needs the program path in its own quotes once there are arguments,
        # or it mis-parses the command and fails with exit status 1.
        tr = f'"{cmd[0]}"'
        if len(cmd) > 1:
            tr += " " + subprocess.list2cmdline(cmd[1:])
        fd, xml_path = tempfile.mkstemp(suffix=".xml")
        try:
            with os.fdopen(fd, "w", encoding="utf-16") as f:
                f.write(_windows_task_xml(cmd))
            subprocess.run(["schtasks", "/Create", "/F", "/TN", "RT Agent", "/XML", xml_path],
                           check=True, capture_output=True, text=True)
            return ("Scheduled task 'RT Agent' starts at sign-in and restarts itself if it stops. "
                    "It is listed in Task Scheduler and removed with 'rt-agent --uninstall'.")
        except (OSError, subprocess.CalledProcessError):
            # If the richer definition is refused, fall back to a plain login task. A failure
            # here is not fatal: the agent is already running, so report it instead of crashing.
            try:
                subprocess.run(["schtasks", "/Create", "/F", "/SC", "ONLOGON", "/RL", "LIMITED",
                                "/TN", "RT Agent", "/TR", tr],
                               check=True, capture_output=True, text=True)
                return "Scheduled task 'RT Agent' runs at every login."
            except (OSError, subprocess.CalledProcessError) as exc:
                err = (getattr(exc, "stderr", "") or getattr(exc, "stdout", "") or "").strip()
                detail = err.splitlines()[-1].strip() if err else ""
                return ("Could not register auto-start"
                        + (f" ({detail})" if detail else "")
                        + ". The agent is running now; set it to start automatically later with "
                          "'rt-agent --install', or add 'RT Agent' in Task Scheduler by hand.")
        finally:
            with contextlib.suppress(OSError):
                os.unlink(xml_path)
    if sys.platform == "darwin":
        plist = Path.home() / "Library" / "LaunchAgents" / "com.rt.agent.plist"
        plist.parent.mkdir(parents=True, exist_ok=True)
        args = "".join(f"<string>{a}</string>" for a in cmd)
        plist.write_text(
            '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>'
            f"<key>Label</key><string>com.rt.agent</string><key>ProgramArguments</key><array>{args}</array>"
            "<key>RunAtLoad</key><true/><key>KeepAlive</key><true/></dict></plist>\n")
        return f"Launch agent written to {plist}. Also grant Screen Recording and Accessibility in System Settings."
    desktop = Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "autostart" / "rt-agent.desktop"
    desktop.parent.mkdir(parents=True, exist_ok=True)
    desktop.write_text("[Desktop Entry]\nType=Application\nName=RT Agent\n"
                       f"Exec={subprocess.list2cmdline(cmd)}\nX-GNOME-Autostart-enabled=true\n")
    return f"Autostart entry written to {desktop}."


def remove_autostart() -> None:
    if sys.platform == "win32":
        subprocess.run(["schtasks", "/Delete", "/F", "/TN", "RT Agent"], capture_output=True)
    elif sys.platform == "darwin":
        (Path.home() / "Library" / "LaunchAgents" / "com.rt.agent.plist").unlink(missing_ok=True)
    else:
        (Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "autostart" / "rt-agent.desktop").unlink(missing_ok=True)


def enroll(server: str, token: str) -> dict:
    body = json.dumps({"token": token, "info": tools.system_info(VERSION), "version": VERSION}).encode()
    req = urlrequest.Request(server.rstrip("/") + "/api/connector/enroll", data=body,
                             headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urlrequest.urlopen(req, timeout=20) as r:
            return json.loads(r.read())
    except HTTPError as e:
        detail = json.loads(e.read() or b"{}").get("detail", str(e))
        raise SystemExit(f"Enrollment failed: {detail}")


def main(argv: list[str] | None = None) -> int:
    # Must run before any window, screen capture or mouse input exists.
    platform_setup.enable_dpi_awareness()
    platform_setup.attach_parent_console()

    p = argparse.ArgumentParser(prog="rt-agent", description="RT remote support agent")
    p.add_argument("--server", default=None, help="Server URL, e.g. https://support.example.com")
    p.add_argument("--code", help="Session code from your technician (attended support)")
    p.add_argument("--enroll", metavar="TOKEN", help="Register this computer for unattended access")
    p.add_argument("--install", action="store_true", help="With --enroll: start the agent at every login")
    p.add_argument("--run", action="store_true", help="Run as the unattended agent (used by autostart)")
    p.add_argument("--uninstall", action="store_true", help="Remove unattended access from this computer")
    p.add_argument("--console", action="store_true", help="Use the text interface instead of windows")
    p.add_argument("--demo", action="store_true", help="Share a synthetic test screen (for development)")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args(argv)

    platform_setup.setup_logging(config_path().parent, args.verbose)
    cfg = load_config()
    server = args.server or embedded_server() or cfg.get("server") or DEFAULT_SERVER

    if args.uninstall:
        forget_device()
        print("Unattended access removed from this computer.")
        return 0

    if args.enroll:
        if not server:
            p.error("--server is required")
        res = enroll(server, args.enroll)
        cfg.update(server=server, device_token=res["device_token"])
        save_config(cfg)
        print(f"This computer is registered (device {res['device_id']}).")
        if args.install:
            print(install_autostart())
        print("A red banner will appear on screen whenever a technician connects.")
        if not args.run:
            return 0

    if not server:
        p.error("--server is required")

    ui = make_ui(force_console=args.console)
    if isinstance(ui, ConsoleUI) and not platform_setup.has_console():
        # Windowed build without a working Tk: there is no way to ask for consent.
        logging.error("No window system or console available; cannot ask for consent.")
        return 1
    unattended = (args.run or not args.code) and bool(cfg.get("device_token")) and not args.code

    def worker() -> None:
        code = args.code
        if not unattended and not code:
            code = ui.ask_code()
            if not code:
                return
        missing = [] if args.demo else platform_setup.mac_missing_permissions(prompt=True)
        if missing:
            ui.notify(
                "To let your technician help you, allow this app in System Settings → Privacy & Security → "
                + " and ".join(missing) + ".\n\nmacOS asks you to reopen the app after allowing Screen Recording.")
            platform_setup.open_mac_privacy_settings(missing[0])
        agent = Agent(server, ui, code=code, device_token=cfg.get("device_token") if unattended else None,
                      demo=args.demo, on_revoked=forget_device, missing_permissions=missing)
        agent.run()

    ui.run(worker)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
