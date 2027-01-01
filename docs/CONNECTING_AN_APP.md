# Connecting an app to Repair Bench

This API lets a workshop app such as Verkly add a **Send to Repair Bench** button. The app sends a repair to the bench, then reads back the status, diagnosis, readings, photos and reports.

API version 1, for Repair Bench 1.1.0 and later.

## How it fits together

- Repair Bench runs on the repairer's own Windows PC. There is no cloud service in between.
- Your app's **server** calls the PC over the local network, on port 47802, using plain HTTP.
- Your app makes every call. Repair Bench does not call your app.
- Repair Bench must be open to answer. If it isn't, keep the repair queued and try again.

Call it from your server, not from the page in the browser. Browsers block calls from an HTTPS page to a local HTTP address, and Repair Bench sends no CORS headers.

It answers private network addresses only: 10.x, 172.16 to 172.31, 192.168.x, and 100.64 to 100.127 (Tailscale). A server on the internet can reach it only through something like Tailscale running on the PC.

The connection is not encrypted, so it should stay on a network the workshop trusts, or go over Tailscale.

## Connecting

1. In Repair Bench, the user opens **Setup, Connections**, types your app's name and presses **Connect an app**.
2. Repair Bench shows a connection code once. It starts with `RB1.`.
3. The user pastes it into your app.

After `RB1.` the code is base64url without padding. It holds this JSON:

```json
{
  "v": 1,
  "urls": ["http://192.168.1.20:47802", "http://BENCH-PC:47802"],
  "token": "rb_0123...",
  "name": "BENCH-PC"
}
```

`urls` has one address for each network the PC is on, most likely first, then the PC's name. Try `GET /v1` on each and keep the first that answers. Store the token as you would a password.

The PC's address can change. If it stops answering, let the user type a new address, or press **Make a new code** in Repair Bench and paste that. A new code replaces the old token, but the repairs stay linked.

```python
import base64, json, urllib.request

def read_code(code):
    if not code.startswith("RB1."):
        raise ValueError("That is not a Repair Bench code")
    body = code[4:]
    return json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))

def call(url, token, method="GET", body=None):
    request = urllib.request.Request(
        url,
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=5) as answer:
        return json.load(answer)
```

Send the token with every call:

```
Authorization: Bearer rb_0123...
```

## Calls

| Call | What it does |
|---|---|
| `GET /v1` | Checks the connection |
| `PUT /v1/repairs/{ref}` | Sends a repair, or updates one you sent before |
| `GET /v1/repairs/{ref}` | Reads one repair |
| `GET /v1/repairs?since=...` | Reads every repair of yours that changed |
| `POST /v1/repairs/{ref}/photos` | Adds a photo |
| `GET /v1/repairs/{ref}/files/{id}` | Downloads a photo or report |

`{ref}` is your own ID for the repair. Use one that never changes, not a code that can be edited. It can have letters, numbers, and `.` `_` `~` `-`, up to 80 characters.

Each connection sees only the repairs it sent.

### Check the connection

`GET /v1`

```json
{
  "app": "CircuitScope OBS Repair Bench",
  "version": "1.1.0",
  "api": 1,
  "name": "BENCH-PC",
  "connection": "Verkly",
  "statuses": ["booked", "diagnosing", "approval", "waiting", "repairing", "testing", "complete", "collected", "unrepairable"],
  "steps": [{ "name": "Booked in", "status": "booked" }, { "name": "Waiting on donor board", "status": "waiting" }]
}
```

### Send or update a repair

`PUT /v1/repairs/device-1042`

```json
{
  "url": "https://verkly.example/devices/1042",
  "device": "PlayStation 5",
  "model": "CFI-1216A",
  "serial": "S01-0000000",
  "accessories": "Power lead",
  "issue": "No power, beeps once then off",
  "status": "booked",
  "customer": {
    "name": "Sam Example",
    "phone": "07700 900123",
    "email": "sam@example.com",
    "address": ""
  },
  "charges": [{ "name": "Power repair", "qty": 1, "price": 60 }]
}
```

Only `device` is required, and only the first time. Leave out anything you don't want to send.

- `url` gives the repair an **Open in Verkly** button in Repair Bench.
- `issue` and `device` can appear on the user's live stream. Keep private details out of them.
- The new repair joins the list in Repair Bench and the user sees a message. It does not go on stream until they open it on the bench.
- A customer with the same name, and the same phone or email, is reused.

The answer is `201` for a new repair and `200` for an update. It is the repair as shown below, plus:

- `created_now`: true if this call made it.
- `kept`: the fields you changed that were left alone.

**Nobody's work gets overwritten.** Repair Bench remembers what you last sent. If the repairer has since changed a field, their version stays and the field name comes back in `kept`. A status you send is used whenever it differs from the last status you sent.

It is safe to send the same thing twice, so retry freely.

If the repairer deleted it, you get `410`. To make a new repair in its place, send it again with `"again": true`. Do that only when the user presses the button, not from automatic updates.

### Read a repair

`GET /v1/repairs/device-1042`

```json
{
  "ref": "device-1042",
  "number": "RB-0031",
  "deleted": false,
  "status": "complete",
  "step": "Complete",
  "on_bench": false,
  "created": "2026-12-30T09:00:00.0000000Z",
  "updated": "2026-12-30T11:42:10.0000000Z",
  "finished": "2026-12-30T11:42:10.0000000Z",
  "seconds": 2710,
  "device": "PlayStation 5",
  "model": "CFI-1216A",
  "serial": "S01-0000000",
  "issue": "No power, beeps once then off",
  "diagnosis": "Shorted capacitor on the 12 V rail",
  "work": "Replaced C4012\nTested for 2 hours",
  "result": "Repaired. Starts and plays normally.",
  "warranty": "90 days",
  "parts": [{ "name": "Capacitor", "number": "", "ref": "C4012" }],
  "charges": [{ "name": "Power repair", "qty": 1, "price": 60 }],
  "quote": null,
  "results": [
    { "id": 7, "at": "2026-12-30T10:05:00.0000000Z", "tool": "meter", "title": "12 V rail: 12.04 V", "summary": "" }
  ],
  "files": [
    {
      "id": 12, "kind": "photo", "name": "Phone 2026-12-30 100200.jpg", "caption": "Before",
      "size": 482113, "sha256": "...", "from_you": false,
      "path": "/v1/repairs/device-1042/files/12"
    }
  ],
  "open": "http://localhost:47800/repair/31"
}
```

- `status` is one of the names listed by `GET /v1`.
- `step` is the name the repairer gave that step, for showing to people. Repairers can add and rename steps, and each one always maps to one of the statuses. Added in 1.4.0.
- `seconds` is the time on the bench, and keeps counting while the timer runs.
- `quote` is `null`, or has `status` (`sent`, `approved` or `declined`), `total`, `by`, `at` and `decided`.
- `results`, and the photos in `files`, are only those the repairer ticked **In report**. PDF reports are always included.
- `kind` is `photo` or `report`.
- `from_you` marks photos you sent, so you don't import them again.
- `open` works as an **Open in Repair Bench** link, but only in a browser on the bench PC.

Private notes, customer details and firmware backups are never sent.

### Find what changed

`GET /v1/repairs?since=2026-12-30T09:00:00Z`

```json
{ "next": "2026-12-30T11:42:10.0000000Z", "more": false, "repairs": [] }
```

`repairs` has the same objects as above, oldest change first, up to 200 at a time. Use `next` as `since` in your next call. If `more` is true, call again straight away. Leave out `since` the first time to get everything.

Once a minute is plenty. Your own updates count as changes too. A deleted repair comes back as `ref`, `number`, `updated` and `"deleted": true`.

### Add a photo

`POST /v1/repairs/device-1042/photos?caption=Front`

Send the JPEG or PNG itself as the body, up to 30 MB. The answer is `{ "id": 12, "added": true }`. The same picture is never added twice.

## Matching statuses

A suggestion for Verkly:

| Verkly | Repair Bench |
|---|---|
| In the queue, accepted | `booked` |
| Diagnosing | `diagnosing` |
| Waiting for the client to approve the price | `approval` |
| Awaiting parts | `waiting` |
| In repair | `repairing` or `testing` |
| Ready | `complete` |
| Returned | `collected` |
| Not fixed | `unrepairable` |

## Errors

Errors look like this. `message` is plain English and can be shown to the user.

```json
{ "error": "wrong_token", "message": "This connection has been removed or its code was replaced. Connect again with a new code." }
```

| Code | `error` | Meaning |
|---|---|---|
| 400 | `bad_json`, `bad_field`, `bad_status`, `bad_url`, `bad_ref`, `bad_since`, `bad_request`, `no_device` | Something in the call is wrong. Don't retry it unchanged. |
| 401 | `wrong_token` | Ask the user to connect again. |
| 403 | `not_local` | The call came from outside the local network. |
| 404 | `unknown_repair`, `unknown_file`, `not_found` | It isn't there, or isn't yours. |
| 405 | `not_allowed` | That call doesn't exist. |
| 410 | `deleted` | The repairer deleted it. |
| 413 | `too_big` | Over 1 MB of JSON, or a photo over 30 MB. |
| 415 | `not_a_photo` | Not a JPEG or PNG. |
| 429 | `slow_down` | Too many wrong tokens. Wait a minute. |
| 500 | `failed` | A fault in Repair Bench. Try again later. |

No answer at all usually means Repair Bench is closed, the PC is asleep or on a new address, or Windows Firewall is blocking it.

New fields and new `error` names may be added to version 1, so ignore any you don't know. Anything that would break your app gets a new version number.

## Suggested button

1. **Settings:** a box for the connection code, a **Test** button that calls `GET /v1`, and **Disconnect**.
2. **On each repair:** **Send to Repair Bench**. Afterwards, show the Repair Bench number and status.
3. **In the background:** check for changes about once a minute, and copy the diagnosis, work, photos and report into the repair's journal.
