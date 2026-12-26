# YouTube autopilot

A private page inside Claude that runs several YouTube channels from one place: it shows what goes out next, checks finished videos and schedules all of them with one press, keeps the calendar, and compares every video with what its channel usually gets.

- **Today:** what needs a person, most pressing first, and the next departures. The band turns orange only when a video or a task has failed.
- **Calendar:** channels side by side, past days coloured by views against the channel's own normal, free days ready to be filled.
- **New video:** finished videos from the record sheets, a file from Drive or from this device. Title and description are checked against YouTube's limits and against the other videos before anything is sent. Claude can rewrite them from the facts in the sheet.
- **Results:** views of the week, the strongest videos, each channel's normal, and what Claude reads in the numbers. Titles and descriptions in six languages to paste into YouTube Studio.
- **Automation:** switches for the scheduled tasks that make videos, each channel's days and time, and a log of what this page has done.

It uses the connections the owner already has in Claude (Buffer, Google Sheets, Google Drive, scheduled tasks). There is no server, no key and no password. Nothing is posted without a press.

## How a video gets out

```
check → mark the row → open the file to its link → upload to Buffer → wait for it → create the post → look again → write the sheet
```

Each step is stored before it starts, so a job that was cut off (closed app, lost connection) goes on where it stopped. If the answer to "create the post" gets lost, the calendar is read again before anything is repeated, so no video goes out twice. Two devices cannot work at once, and a row another task has taken is left alone.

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
| `tests/fake` | an invented account that answers like the real services |

Plain ES modules with types in JSDoc, checked by `tsc` in strict mode. No build step: the files in `page/` are the files that are served.

## Working on it

```bash
npm ci
npm run check     # types and unit tests
npm run e2e       # presses through every view in Chromium; needs Playwright
npm run preview   # the page with the invented account, http://localhost:4173
```

`?scene=failed`, `calm`, `empty`, `refused`, `sheets`, `slow`, `first` and `outside` show other situations. `npm run vendor` copies the libraries again after an update.

**This repository is public.** Channels, sheets and task ids live only in the page's private store. A test fails if one shows up in the source.
