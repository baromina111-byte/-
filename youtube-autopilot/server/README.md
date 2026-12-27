# DAYMOV Studio

The direct line from Claude to YouTube: a small server of one's own that holds the permission for each channel, uploads films, and lets YouTube publish them at their time. Claude reaches it as a custom connector, and so does the management page in `../page`.

- **No middleman:** films go from a Google Drive link, or straight from the caller, to YouTube. There is no monthly count of posts and no limit on channels.
- **Nothing has to stay open:** a scheduled film lies on YouTube as private with its publishing time. YouTube does the rest.
- **More than other schedulers offer:** titles and descriptions in every language, thumbnails for Shorts, views by country.
- **It cannot delete:** there is no tool for it, and "잠시 멈춤" on the settings page stops every change at once.

## How a film gets there

```
order → stored under its own name → fetched in pieces of 32 MB → sent to YouTube's upload session → checked → thumbnail
```

The order is stored before anything is sent. A call that is cut off is carried on by the next one: YouTube is asked how much has arrived, and the rest follows.

No film goes out twice, and none at a time nobody chose:

- The same order again finds the first one. When only the last answer was lost, YouTube is asked for the film before anything is sent again. While it does not say whether the film is there, nothing is sent and the upload is not called failed, so nobody has a reason to order it once more. YouTube may still be putting the film together: its session is given a minute for that, and its list of new videos ten. After a day without an answer the person is asked to look for the film.
- A changed order under the same name takes the place of one whose film has not arrived. After that it is refused in words, with the id of the video that is there. One that cannot be carried out leaves the first alone.
- One call at a time holds an upload. Every request that carries a part of a film ends before that hold does, and a call that lost its hold writes nothing down.
- A film whose time has passed is not sent. "잠시 멈춤" and taking a channel out stop films that are on their way before their next piece. What has arrived stays known, so a channel that comes back does not get it twice.

## Who gets in

| Door | How |
|---|---|
| Google → server | OAuth web client that the owner makes; refresh tokens are stored under AES-256-GCM with a key that lies outside the database |
| Claude → server | OAuth 2.1 with PKCE and rotating keys; only Claude's own callback addresses are accepted, and the owner says yes on the settings page |
| Owner → settings page | a one-time link for each browser; a browser that has been in before also gets in by signing in to Google with a channel that is connected here |

Keys, codes, links and sessions are stored as SHA-256 only. Whoever is not signed in leaves nothing in the database and can have nothing asked of Google: what has to be remembered about a visitor travels with the browser, sealed. An address for sending a film belongs to one order and closes with it, and with Claude's connection. When two turn out to hold that connection, both are out, and the settings page says so.

Should `VAULT_KEY` ever be lost, a new one does not lock the owner out: the Google client and the channels are given once more on the settings page.

## Layout

| Path | Holds |
|---|---|
| `src/app.js` | every address of the server |
| `src/mcp.js`, `src/tools.js` | the protocol (2025-11-25 and 2026-07-28) and what Claude can do |
| `src/oauth.js`, `src/settings.js`, `src/google.js` | letting Claude, the owner and the channels in |
| `src/uploads.js`, `src/source.js` | films on their way |
| `src/videos.js`, `src/youtube.js` | what a video says about itself, and YouTube's API |
| `src/store.js`, `src/vault.js`, `schema.sql` | the database and the locks |
| `site/` | the settings page |
| `functions/` | the door on Cloudflare Pages |

Plain ES modules without dependencies, made for Cloudflare's free plan: 10 ms of computing and 50 requests to others for each call. Films stream through and are never held in memory.

## Working on it

From `youtube-autopilot/`:

```bash
npm run check        # types and unit tests, with an invented Google
npm run e2e:server   # the same in Cloudflare's own runtime, with a browser and the official clients
```

## Putting it online

1. Create a D1 database, put its id into `wrangler.toml`, and run `npx wrangler d1 execute daymov-studio --remote --file schema.sql`.
2. `npx wrangler pages project create daymov-studio --production-branch main`
3. Make the key, without showing it: `node -e "process.stdout.write(crypto.getRandomValues(Buffer.alloc(32)).toString('base64'))" | npx wrangler pages secret put VAULT_KEY --project-name daymov-studio`
4. `npx wrangler pages deploy --branch main`
5. Make a link for the owner: `node scripts/link.mjs` prints an address with a random key in its `#` part and the SQL that stores its fingerprint.

The settings page leads through the rest: the Google client, the channels, and the connection in Claude. The client has to be made as **External** and published: Google's quicker "Personal" kind lets in only the default channel of the account that made it, and answers `client_user_mismatch` for every channel with a Brand Account.
