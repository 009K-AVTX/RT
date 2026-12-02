# Wire protocol

All messages are JSON text frames except screen frames, which are binary.

## Agent ⇄ server — `wss://host/api/ws/agent`

First message from the agent:

```json
{"type": "hello", "version": "0.1.0", "info": {...system info...}, "code": "ABC123"}
{"type": "hello", "version": "0.1.0", "info": {...}, "device_token": "..."}   // unattended
```

Server replies `{"type":"welcome", session_id, session_name, mode, org, technician, consent_required}`
or `{"type":"error", message}` and closes.

| Agent → server | Meaning |
|---|---|
| `consent {granted}` | Answer to the prompt (attended). Until granted, frames and most messages are dropped by the server. |
| binary | Screen frame, relayed to every operator of the session |
| `monitors`, `sysinfo`, `stats`, `clipboard`, `fs_*`, `term_*`, `chat`, `error` | Relayed to one operator if `op` is set, otherwise to all |
| `guest_end` | The person at the computer pressed *End session* |

| Server → agent | Meaning |
|---|---|
| `operator_join {op, name}` / `operator_leave {op}` | A technician window opened/closed. The agent streams only while at least one is open. |
| `request_keyframe` | Send a full frame next |
| `end` / `revoked` | Session ended by a technician / device removed |
| any operator message below | Forwarded with `op` added |

## Operator (session window) ⇄ server — `wss://host/api/ws/operator/<session_id>`

First message: `{"type":"auth","token":"<JWT>"}`. Server replies
`{"type":"hello", op, agent_connected, consent, info}`, then sends `agent_status {connected, consent, declined, info}`
on changes, `session_ended`, `guest_ended`, `pong {t}`.

Operator messages forwarded to the agent (anything else is dropped):

| Type | Fields |
|---|---|
| `mouse` | `action: move/down/up/wheel`, `x`, `y` (0–1 of the monitor), `button` (0 left, 1 middle, 2 right), `dx`, `dy` |
| `key` | `action: down/up`, `code` (KeyboardEvent.code) |
| `type_text` | `text` |
| `special_key` | `name: ctrl_alt_del / win / alt_tab / run / desktop / lock` |
| `set_monitor` | `index` |
| `set_quality` | `quality` (20–95), `scale` (0.25–1), `fps` (1–30) |
| `request_keyframe`, `clipboard_get`, `sysinfo` | — |
| `clipboard_set` | `text` |
| `chat` | `text` |
| `fs_list` | `path`, `req` → `fs_list_result {req, path, parent, entries, roots, home}` |
| `fs_download` | `path`, `req` → `fs_download_begin {name,size}`, `fs_chunk {seq,data(base64)}`…, `fs_download_end` |
| `fs_upload_begin` / `fs_upload_chunk` / `fs_upload_end` | `req`, `dir`, `name` / `data` (base64) → `fs_upload_ready`, `fs_upload_done {path}` |
| `term_open` / `term_input` / `term_resize` / `term_close` | `term`, `cols`, `rows`, `data` → `term_output {term,data}`, `term_exit` |

## Screen frames (binary, little-endian)

```
keyframe: u8 1 | u16 width | u16 height | JPEG
delta:    u8 2 | u16 width | u16 height | u16 count |
          count × ( u16 x | u16 y | u16 w | u16 h | u32 length | JPEG )
```

Width and height are of the encoded (possibly scaled) image; tile rectangles use the same space.
