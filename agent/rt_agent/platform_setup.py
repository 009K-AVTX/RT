"""Operating-system setup that must happen before capture, input or windows start.

Windows: make the process DPI aware. Without it, on a display scaled to 125% or
150% (the default on most laptops) the screen is captured in physical pixels
but the mouse is positioned in scaled pixels, so every click lands in the
wrong place.

macOS: screen capture needs the Screen Recording permission (without it only
the wallpaper is captured) and remote control needs Accessibility (without it
clicks and keys are silently dropped). Both are granted by the user in System
Settings; we can only check and open the prompt.
"""

from __future__ import annotations

import logging
import sys
from pathlib import Path

log = logging.getLogger("rt.platform")

IS_WINDOWS = sys.platform == "win32"
IS_MAC = sys.platform == "darwin"
FROZEN = getattr(sys, "frozen", False)


def enable_dpi_awareness() -> None:
    if not IS_WINDOWS:
        return
    import ctypes

    try:
        # Per-monitor DPI aware (Windows 8.1+).
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
        return
    except Exception:
        pass
    try:
        ctypes.windll.user32.SetProcessDPIAware()  # Windows Vista/7 fallback
    except Exception as e:
        log.warning("Could not enable DPI awareness: %s", e)


def has_console() -> bool:
    """False for the windowed Windows/macOS builds, which have no stdin/stdout."""
    return sys.stdin is not None and sys.stdout is not None


def setup_logging(log_dir: Path, verbose: bool) -> None:
    level = logging.DEBUG if verbose else logging.INFO
    fmt = "%(asctime)s %(levelname)s %(name)s: %(message)s"
    if sys.stderr is None:
        # Windowed build: no console to write to, so log to a file next to the config.
        log_dir.mkdir(parents=True, exist_ok=True)
        logging.basicConfig(level=level, format=fmt, filename=str(log_dir / "agent.log"), encoding="utf-8")
    else:
        logging.basicConfig(level=logging.DEBUG if verbose else logging.WARNING, format=fmt)


# ------------------------------------------------------------------ macOS ---------------

def mac_missing_permissions(prompt: bool = True) -> list[str]:
    """Return the macOS permissions still missing ("Screen Recording", "Accessibility").

    With prompt=True, macOS shows its own permission dialogs and adds the app to
    the lists in System Settings, so the user only has to tick the box.
    """
    if not IS_MAC:
        return []
    missing: list[str] = []
    try:
        import Quartz  # pyobjc, installed with pynput on macOS

        if not Quartz.CGPreflightScreenCaptureAccess():
            if prompt:
                Quartz.CGRequestScreenCaptureAccess()
            missing.append("Screen Recording")
    except Exception as e:  # macOS older than 10.15 has no such permission
        log.info("Screen Recording check unavailable: %s", e)
    try:
        from ApplicationServices import AXIsProcessTrustedWithOptions, kAXTrustedCheckOptionPrompt

        if not AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt: bool(prompt)}):
            missing.append("Accessibility")
    except Exception as e:
        log.info("Accessibility check unavailable: %s", e)
    return missing


def open_mac_privacy_settings(pane: str) -> None:
    import subprocess

    anchor = {"Screen Recording": "Privacy_ScreenCapture", "Accessibility": "Privacy_Accessibility"}.get(pane, "Privacy")
    subprocess.run(["open", f"x-apple.systempreferences:com.apple.preference.security?{anchor}"], check=False)


def attach_parent_console() -> None:
    """Windowed Windows build started from PowerShell/cmd: print into that window.

    A windowed .exe has no console of its own, so messages from --enroll,
    --uninstall or --help would be lost. Double-clicking has no parent console,
    so this does nothing then.
    """
    if not (IS_WINDOWS and sys.stdout is None):
        return
    import ctypes

    if ctypes.windll.kernel32.AttachConsole(-1):  # ATTACH_PARENT_PROCESS
        out = open("CONOUT$", "w", encoding="utf-8", buffering=1)
        sys.stdout = out
        sys.stderr = out
