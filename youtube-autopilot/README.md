# YouTube autopilot

A private page inside Claude that runs several YouTube channels from one place: it shows what goes out next, checks finished videos and schedules all of them with one press, keeps the calendar, and compares every video with what its channel usually gets.

- **Today:** what needs a person, most pressing first, and the next departures. The band turns orange only when a video or a task has failed.
- **Calendar:** channels side by side, past days coloured by views against the channel's own normal, free days ready to be filled.
- **New video:** finished videos from the record sheets, a file from Drive or from this device. Title and description are checked against YouTube's limits and against the other videos before anything is sent. Claude can rewrite them from the facts in the sheet.
- **Results:** views of the week, the strongest videos, each channel's normal, the countries that watch, and what Claude reads in the numbers.
- **Other languages:** Claude writes title and description in six languages. On a directly connected channel they go onto YouTube with the video; elsewhere they are there to paste into YouTube Studio.
- **Automation:** switches for the scheduled tasks that make videos, each channel's days and time, and a log of what this page has done.

It uses the connections the owner already has in Claude (Buffer, Google Sheets, Google Drive, scheduled tasks). The page holds no key and no password. Nothing is posted without a press.

A channel reaches YouTube in one of three ways: through **Buffer**; **directly**, through the owner's own small server in [`server/`](server/README.md), which is added to Claude as a connector; or **by hand**, with the page giving the file and the words and noting the result. The page works without the server and only asks for that connector once the owner has pressed for it.

## How a video gets out

```
Buffer    check → mark the row → open the file to its link → upload → wait for it → create the post → look again → write the sheet
directly  check → mark the row → write the other languages → open the file to its link → send it to YouTube → look again → write the sheet
```

Each step is stored before it starts, so a job that was cut off (closed app, lost connection) goes on where it stopped. If the answer to "create the post" gets lost, the calendar is read again before anything is repeated, and the server knows every upload by a name the page has given it, so no video goes out twice. Two devices cannot work at once, and a row another task has taken is left alone.

## Buffer counts requests

Buffer's free plan allows [3,000 requests in 30 days](https://developers.buffer.com/guides/api-limits.html), and the scheduled tasks draw on the same count. Every answer says how many are left, so the page paces itself (`page/app/domain/budget.js`): its own looks may take a quarter of what is left at any moment, about one an hour on the free plan, none while it is out of sight, and none once little is left. Opening the page costs four requests at most, plus one for each video whose title it does not know yet. The numbers are shown under Automation.

## Buffer counts places

The calendar allows as many scheduled videos in each channel as the free plan does: ten, as [Buffer's help page](https://support.buffer.com/articles/how-many-posts-can-i-schedule-in-advance-Kmy2IEecqm) puts it. Buffer's [page for programs](https://developers.buffer.com/types/OrganizationLimits.html) describes the same number for the whole account. Should Buffer refuse a video while ten are scheduled in all channels together, the job stops with that reason and goes on later from the same step, and the rest of a batch is not sent.

## Layout

| Folder | Holds |
|---|---|
| `page/app/domain` | rules without side effects: time zones, free days, checks, views, the to-do list |
| `page/app/connectors` | one adapter for each service; the only code that knows its tools and answers |
| `page/app/state` | what is known (`store`), what can be done (`service`), the resumable upload (`publish`), the page's memory (`storage`) |
| `page/app/ui` | views and windows |
| `page/vendor` | Preact, signals and htm as published, with licences |
| `server` | the direct connection to YouTube: Cloudflare Pages Functions with a database, its settings page and its own tests |
| `tests/fake` | an invented account that answers like the real services |

Plain ES modules with types in JSDoc, checked by `tsc` in strict mode. No build step: the files in `page/` are the files that are served. `tests/unit/direct.test.js` runs the page against the real server code with an invented Google behind it, so the two cannot drift apart.

## Working on it

```bash
npm ci
npm run check     # types and unit tests
npm run e2e       # presses through every view in Chromium; needs Playwright
npm run e2e:server  # the server in Cloudflare's own runtime; needs Miniflare
npm run preview   # the page with the invented account, http://localhost:4173
```

`?scene=direct`, `joining`, `failed`, `calm`, `empty`, `refused`, `sheets`, `slow`, `first` and `outside` show other situations. `npm run vendor` copies the libraries again after an update.

**This repository is public.** Channels, sheets and task ids live only in the page's private store. A test fails if one shows up in the source.
