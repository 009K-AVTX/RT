"""Mouse and keyboard injection.

The browser sends mouse positions as fractions (0..1) of the shared monitor and
keys as KeyboardEvent.code values ("KeyA", "ShiftLeft", "Enter", ...).
"""

from __future__ import annotations

import logging
import sys

from .capture import Monitor

log = logging.getLogger("rt.input")

_BUTTONS = {0: "left", 1: "middle", 2: "right"}


class InputInjector:
    def __init__(self) -> None:
        from pynput import keyboard, mouse

        self._kb_mod = keyboard
        self._mouse = mouse.Controller()
        self._kb = keyboard.Controller()
        self._Button = mouse.Button
        K = keyboard.Key
        self._special = {
            "Enter": K.enter, "NumpadEnter": K.enter, "Escape": K.esc, "Backspace": K.backspace, "Tab": K.tab,
            "Space": K.space, "Delete": K.delete, "Insert": K.insert, "Home": K.home, "End": K.end,
            "PageUp": K.page_up, "PageDown": K.page_down,
            "ArrowUp": K.up, "ArrowDown": K.down, "ArrowLeft": K.left, "ArrowRight": K.right,
            "ShiftLeft": K.shift_l, "ShiftRight": K.shift_r, "ControlLeft": K.ctrl_l, "ControlRight": K.ctrl_r,
            "AltLeft": K.alt_l, "AltRight": K.alt_r, "MetaLeft": K.cmd_l, "MetaRight": K.cmd_r,
            "CapsLock": K.caps_lock, "ContextMenu": getattr(K, "menu", K.alt_l),
            "PrintScreen": getattr(K, "print_screen", K.home), "Pause": getattr(K, "pause", K.home),
            "NumLock": getattr(K, "num_lock", K.home), "ScrollLock": getattr(K, "scroll_lock", K.home),
        }
        for i in range(1, 21):
            k = getattr(K, f"f{i}", None)
            if k is not None:
                self._special[f"F{i}"] = k
        self._chars = {
            "Minus": "-", "Equal": "=", "BracketLeft": "[", "BracketRight": "]", "Backslash": "\\",
            "Semicolon": ";", "Quote": "'", "Backquote": "`", "Comma": ",", "Period": ".", "Slash": "/",
            "NumpadAdd": "+", "NumpadSubtract": "-", "NumpadMultiply": "*", "NumpadDivide": "/",
            "NumpadDecimal": ".", "IntlBackslash": "\\",
        }

    def _key(self, code: str):
        if code in self._special:
            return self._special[code]
        if code.startswith("Key") and len(code) == 4:
            return code[3].lower()
        if code.startswith("Digit") and len(code) == 6:
            return code[5]
        if code.startswith("Numpad") and code[6:].isdigit():
            return code[6:]
        return self._chars.get(code)

    def mouse(self, msg: dict, mon: Monitor) -> None:
        x = mon.left + max(0.0, min(1.0, float(msg.get("x", 0)))) * (mon.width - 1)
        y = mon.top + max(0.0, min(1.0, float(msg.get("y", 0)))) * (mon.height - 1)
        self._mouse.position = (int(x), int(y))
        action = msg.get("action")
        btn = getattr(self._Button, _BUTTONS.get(int(msg.get("button", 0)), "left"))
        if action == "down":
            self._mouse.press(btn)
        elif action == "up":
            self._mouse.release(btn)
        elif action == "wheel":
            dy = float(msg.get("dy", 0))
            dx = float(msg.get("dx", 0))
            self._mouse.scroll(int(-dx / 40) if dx else 0, int(-dy / 40) or (-1 if dy > 0 else 1 if dy < 0 else 0))

    def key(self, msg: dict) -> None:
        k = self._key(str(msg.get("code", "")))
        if k is None:
            return
        if msg.get("action") == "down":
            self._kb.press(k)
        else:
            self._kb.release(k)

    def type_text(self, text: str) -> None:
        self._kb.type(text[:10000])

    def special(self, name: str) -> None:
        K = self._kb_mod.Key
        combos = {
            "win": [K.cmd],
            "alt_tab": [K.alt, K.tab],
            "task_manager": [K.ctrl, K.shift, K.esc],
            "lock": [K.cmd, "l"],
            "run": [K.cmd, "r"],
            "desktop": [K.cmd, "d"],
        }
        if name == "ctrl_alt_del":
            # Windows only accepts Ctrl+Alt+Del from a SYSTEM service (SendSAS). Until the
            # service build exists, open Task Manager instead, which covers most uses.
            name = "task_manager"
        keys = combos.get(name)
        if not keys:
            return
        for k in keys:
            self._kb.press(k)
        for k in reversed(keys):
            self._kb.release(k)

    def release_all(self) -> None:
        """Release modifiers so a dropped connection can't leave Shift/Ctrl stuck down."""
        K = self._kb_mod.Key
        for k in (K.shift, K.shift_r, K.ctrl, K.ctrl_r, K.alt, K.alt_r, K.cmd):
            try:
                self._kb.release(k)
            except Exception:
                pass
        for b in (self._Button.left, self._Button.right, self._Button.middle):
            try:
                self._mouse.release(b)
            except Exception:
                pass


class DemoInjector:
    """Records input onto the demo screen instead of controlling the real machine."""

    def __init__(self, demo) -> None:
        self.demo = demo

    def mouse(self, msg: dict, mon: Monitor) -> None:
        self.demo.cursor = (int(float(msg.get("x", 0)) * mon.width), int(float(msg.get("y", 0)) * mon.height))

    def key(self, msg: dict) -> None:
        code = str(msg.get("code", ""))
        if msg.get("action") == "down":
            if code.startswith("Key"):
                self.demo.typed += code[3:].lower()
            elif code == "Space":
                self.demo.typed += " "
            elif code == "Backspace":
                self.demo.typed = self.demo.typed[:-1]

    def type_text(self, text: str) -> None:
        self.demo.typed += text

    def special(self, name: str) -> None:
        self.demo.typed += f"[{name}]"

    def release_all(self) -> None:
        pass


def make_injector(demo_source=None):
    if demo_source is not None:
        return DemoInjector(demo_source)
    try:
        return InputInjector()
    except Exception as e:  # no display server, missing permissions (macOS Accessibility), etc.
        log.warning("Remote control unavailable (%s). View only.", e)
        print(f"Remote control is unavailable on this computer: {e}", file=sys.stderr)
        return None
