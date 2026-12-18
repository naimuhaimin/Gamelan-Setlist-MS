# Anjung Live (Gamelan Queue MS)

Real-time stage setlist / cue / loop sync for Gamelan Melayu ensembles at Konvokesyen. It does **not** play audio. See `README.md` for roles and the day-of workflow.

## Commands

- `npm run dev`: dev server on `0.0.0.0:3000`, reachable from phones on the same Wi-Fi
- `npm run build`: production build and type check (there are no tests)
- `npx tsc --noEmit`: quick type check

## Stack

Next.js 14 App Router, React 18, TypeScript, Tailwind, Lucide icons, `@supabase/supabase-js`, `qrcode`, Inter via `next/font`. Path alias `@/` maps to the repo root. Deployed on Vercel; env vars are `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` (Config, not Secret).

## Rules

- **No hardcoded instruments or songs.** They live only in the Supabase `instruments` and `songs` tables. Never add presets, seeds or fallbacks to code.
- A `Song` has ONLY `title`, `intro_bar_count` + `intro_unit` ('bars' | 'beats'; the count is in that unit), `intro_instruments`, `loop_count`, `rhythms` (text[], ordered). Show intro lengths with `formatIntro` / `introUnitWord` from `lib/format.ts`, never a hardcoded "bars". Add fields only when the user asks; a new column needs SQL the user runs in Supabase, plus an update to `supabase-schema.sql`.
- Setlist overrides (`override_*` on `queue_items`, null = use the song's value) never change the library song. `override_intro_unit` goes with `override_intro_bar_count`.
- Song lists are sorted naturally (`naturalCompare` in `lib/supabaseService.ts`) because titles start with numbers.
- UI copy is English with Malay domain terms (Sidang, Bahagian, Konvokesyen).

## Architecture

Supabase is the only backend. There is no server code; the browser talks to Supabase directly.

- `types/index.ts`: domain types, including `ResolvedQueueItem` (a queue item with its overrides applied).
- `lib/supabaseService.ts`: every read and write. Writes **throw** on error. Instrument rename/delete also rewrites the songs and overrides that reference them.
- `lib/stageContext.tsx` (`StageProvider` / `useStage`): loads a full snapshot, subscribes to Realtime (per-table debounced refetch; full resync on reconnect, tab visible and `online`), derives the live stage (`livePart`, `liveQueue`, `activeItem`…), handles roles and permissions, and exposes actions. Actions update local state optimistically, then call the service through `commit()`, which shows an error toast and resyncs on failure.
- Realtime only works for tables in the `supabase_realtime` publication. `roles` is NOT in it, and subscribing to it breaks the whole channel. Don't add it to the channel.
- Auth is client-side. Only Admin needs a passkey (`roles.admin`). Controller and Maestro are open by the user's choice; a Controller can always switch the live Sidang/Bahagian (`canSwitchLive`, `components/LivePicker.tsx`) but can change songs/loops only while the live part has `controller_enabled`. `sessions.maestro_passkey`, `parts.controller_passkey` and the `roles` maestro/controller rows are legacy and unused. The saved Admin sign-in is re-validated after every load.
- `room_state` (`id = 'main_stage'`) is the single live pointer. A finished Bahagian (`is_finished`) counts as NOT live: no LIVE badges/dots, the Live view shows "has ended", the lock screen clears. `is_paused` = on hold; `is_finished` = the live Bahagian has ended (Next on the last song finishes it; Prev returns to the last song; navigation/go-live reset it). Only write `is_finished` when the fetched row has that key. `endLive()` (`EndLiveButton` in `LivePicker.tsx`, for anyone who `canSwitchLive`) stops the stage from any Bahagian: it logs the running Bahagian as finished, then clears `session_id`/`part_id`/`current_queue_item_id`, so every screen shows "Nothing is live yet".
- Ratings: `queue_votes` (queue_item_id, device_id, vote ±1). Device id is a random id in localStorage. Votes load separately (`fetchVotes` returns null if the table is missing → `votesEnabled` false) and use their own realtime channel, so a missing table never breaks the main channel.

## Data shape

Konvo (`events`) → Sidang (`sessions.event_id`) → Bahagian (`parts`) → ordered `queue_items` (kind `song` or `break`; breaks have `break_label`/`break_minutes` and no song). Breaks (shown with `BreakIcon`, a hexagon with a minus) resolve to a stand-in song with `isBreak: true` (see `resolveBreak`), so navigation treats them as items. Konvo thumbnails live in the public Supabase Storage bucket `thumbnails` (`uploadThumbnail`). Konvo realtime uses its own channel like votes.

## UI

- Routes: `/` (HomeView), `/live` (StageView), `/konvo/[id]` (ConvoView), `/sidang/[id]?view=live|list|edit` (SidangView), `/moments?event=<id>|team` (MomentsView), `/library`, `/settings` (SettingsView, reached from the account button; it is not a nav tab).
- `components/AppShell.tsx` (in `app/layout.tsx`): navbar + phone bottom tabs (`TopBar.tsx`), dialogs, toaster, and the lock-screen/chime hooks so they keep running across pages. Use `useShell()` to open dialogs or reach those features.
- `components/Cards.tsx`: Konvo/Sidang/Live-now cards and helpers (`formatDate`, `sidangUrl`).
- `components/ui.tsx`: primitives (Button, IconButton, Modal as a bottom sheet on phones, Field, Input, Stepper, Chip, Toggle, Badge, ConfirmDialog, Toaster). Reuse them.
- `components/StageView.tsx`: the projection screen and the controller's bottom bar (keyboard and presenter-clicker shortcuts, screen wake lock).
- `lib/useLockScreen.ts`: opt-in lock-screen display via the Media Session API (silent looping audio keeps it shown and the page alive; artwork drawn on a canvas). The info is built in `app/page.tsx` so it keeps updating on every tab. `start()` must run from a tap. It's on by default: `AppShell` keeps a per-device preference (`anjung_lockscreen`) and starts it on the next pointerdown/keydown while the preference is on and it isn't running.
- `lib/useChime.ts`: opt-in song-change chime synthesised with Web Audio (mixes with the lock-screen audio instead of replacing it). Triggered in `app/page.tsx` on live part/queue-item change; skipped on devices that `canControl`.
- `components/NowPlayingBar.tsx`: music-app style mini bar above the phone nav (bottom centre on desktop) while `stageLive`: song/intermission, loop, cue, on-hold, setlist progress; tap opens `/live`; controllers get a Next button. Hidden on `/live` and wherever a `StageView` is on screen (it calls `useShell().showingStage()`). While shown it sets `--player-h`, which the chat button, toasts and footer add to their bottom offset.
- `components/SetlistEditor.tsx`, `OverrideModal.tsx`, `SidangModal.tsx`: Maestro tools.
- `components/LibraryView.tsx`: library and song form. `AccountDialogs.tsx`: sign in, instrument picker, share. `AdminDialogs.tsx`: instruments, Admin passkey.
- Design tokens are in `tailwind.config.js`, taken from the Anjung Seni logo: warm black `bg`/`surface`/`raised`, ivory `ink`, gold `brass` (primary actions, cues, loop), deep `bronze`, plus two textile accents: `songket` crimson (LIVE, adjusted songs, 👎, errors) and `jade` (rhythms, intro/beats, finished, 👍). Keep each accent to its meaning. Fonts: Inter (`font-sans`), Playfair Display (`font-display`, titles), Alex Brush (`font-script`, wordmark only). Colours are CSS variables in `app/globals.css` (`:root` = dark, the default; `:root[data-theme='light']` = light); `lib/useTheme.ts` switches them per device (Settings → Appearance) and `themeBootScript` in the layout prevents a flash. Test at 375px width; nothing may scroll sideways. Avoid hardcoded colours.
- Liquid-glass look: `bg-surface`/`bg-raised` are see-through (`--surface-a`/`--raised-a` in `globals.css`) over a slowly drifting orb backdrop (`body::before`, off with reduced motion). Use `glass-edge` on cards, `glass-bar` on fixed bars, `glass-panel` on sheets/toasts (these blur; keep blur off scrolling cards for phone performance), `glass-sheen` on primary buttons, and `ease-fluid` for press/pill transitions.

## Notes

- `.env.local` is gitignored; `.env.example` is the template.
- Commits use Conventional Commits (`feat:`, `fix:`, `refactor:`).
- **Release workflow (owner's rule): never push straight to `main`.** Commit and push to the `staging` branch first; Vercel builds it as a Preview at `anjunglive-git-staging-naimuhaimin.vercel.app`. Only merge `staging` into `main` (the live site, anjunglive.vercel.app) after the owner says it's tested and asks to release.
- **Releasing = `npm run release`** (from a clean `staging`), never a manual merge. It bumps the version in `package.json` + `package-lock.json`, commits `chore: release vX.Y.Z`, pushes staging, fast-forwards `main`, pushes it, and pushes an annotated `vX.Y.Z` tag listing the changes. The bump is picked from the commits since the last tag: `feat!:` / `BREAKING CHANGE` -> major, any `feat:` -> minor, else patch; force one with `npm run release -- minor` (or `--dry` to preview). So commit new features as `feat:` and fixes as `fix:`, or the bump will be wrong. Use major only for a change in what the app is, and only with the owner's OK.
- The version shows at the bottom of Settings (`next.config.mjs` passes `NEXT_PUBLIC_APP_VERSION` from package.json; non-production builds add the branch and short commit, e.g. `v2.3.1 · staging · c61a630`). History: 1.0 = first live-stage version; 2.0 = events app (Events, Sidang tabs, attendance, requests, summaries); 2.3.1 = first tagged release.
- Previews use the same Supabase database as production, so testing there changes live data. Test on throwaway Sidang and restore anything you touch.

## Intermissions & live chat
- Breaks *inside* a Bahagian use the crimson `stop` color token. The **intermission** *between* Bahagian (coffee icon, brass) is shown when a Bahagian is finished and a next one exists: `interludeFor(part)` gives `{label, songs}` (defaults: Kumpulan Kombo Fakulti Muzik; 1 song after B1, 2 after B2, 1 after B3; 0 = none). `parts.interlude_label/interlude_songs` override it; `room_state.interlude_done` tracks guest songs done (reset on goLive/finish). `stageLive` = a Bahagian playing or its intermission.
- Live chat per Sidang: `chat_messages` table, `lib/useChat.ts` (own realtime channel), `components/SidangChat.tsx` (floating launcher on Sidang pages and /live). Hidden until the table exists. Name stored per device (`anjung_chat_name`).
- Both need section 8 of `supabase-schema.sql` run in Supabase.

## Language (English / Bahasa Melayu)
- `lib/i18n.tsx`: `LanguageProvider` (wraps StageProvider in `app/layout.tsx`), `useT()` → `{ t, lang, setLang }`, `tr()` for non-component code, `plural(n, '{n} song', '{n} songs')`. English text is the key; Malay lives in `lib/i18n-ms.ts`. Saved per device (`anjung_lang`), English by default, switch in Settings → Appearance.
- Every component that shows text calls `useT()` so it re-renders on a language switch. New UI text must go through `t()` and get a Malay entry (dev console warns `[i18n] missing Malay for:`).
- Malay must be Malaysian, not Indonesian: Tetapan, Padam, Kongsi, Pautan, Telefon, Muat semula, Kemas kini, Log masuk, Skrin.

## Song notes, Summary, comments, notifications (schema section 10)
- **Song notes**: `songs.notes` (≤200 chars), edited in the Library form, shown via `SongNote` (ui.tsx) on Live, Up next, list, library. `notesEnabled` is false until the column exists; `insertSong`/`updateSong` only send `notes` when set.
- **Summary tab** (`components/SidangSummary.tsx`, `lib/summary.ts`): built from `play_log`, one row each time the stage moves (`logPlay` in stageContext: goToIndex, goLive with `started_part`, finishPart as kind `finish`, un-finish). Every run of a Bahagian counts: a restart adds to its time. Each row lasts until the next row of the Sidang's log, so time while it was finished or another Bahagian was live isn't counted. `goLive` logs a finish for a Bahagian that was still running when the stage switches away. Votes come live from `queue_votes` while the setlist position exists, else from the snapshot taken at finish.
- **Sidang comments**: `sidang_comments` table, same shape as chat; `useChat(sessionId, 'sidang_comments')`.
- **Notifications** (opt-in, Settings): `lib/usePush.ts` registers `/sw.js` (served by `app/sw.js/route.ts`, no fetch handler) and stores the subscription in `push_subscriptions`. `goLive` sets `room_state.live_key` then POSTs `/api/notify`, which reads the stage from the DB itself, claims `notified_key` (one send per go-live) and pushes with `web-push`. Needs `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` (in .env.local and in Vercel for Production and Preview); without them the switch is hidden. iPhone needs the app on the Home Screen.

## Moments wall (schema section 18, 18b, 18c)
- Instagram-style feed at `/moments` (nav tab): posts of 1–10 photos + caption, newest first, one scroll, captions inline (3 lines, "more" expands in place). `components/MomentsView.tsx` (feed, `PhotoCarousel`, composer, `MomentsStrip` on event pages), `lib/useMoments.ts` (pages of 8, own realtime channel; `available` false until the table exists).
- `moments` table + public `moments` storage bucket (images only, 5 MB). `photos` = storage paths in order; `aspect` = first photo's width/height clamped 0.8–1.91, used as the frame for every photo in the post. `event_ids` tags any number of events (empty = team moment; no FK, a trigger on `events` delete untags it); the composer pre-selects events happening today. The event filter uses `contains`. `happened_on` (DATE, 18c) is the day it happened, chosen in the composer (today by default, can be earlier for photos shared later); the feed is ordered by `happened_on` desc then `created_at` desc and pages with that pair as the cursor. Backdated posts show the date instead of "2h ago".
- Likes and comments (schema 18d): `moment_likes` (one per device per post) and `moment_comments`, both cascade with the post and use REPLICA IDENTITY FULL. `lib/useMomentSocial.ts` loads counts for the posts on screen on its own channel (`enabled` false until the tables exist, then the heart/comment row is hidden). Heart = `songket` when liked; double-tap a photo to like. `MomentComments` is the sheet; delete = own comment or Maestro/Admin.
- Photos are shrunk on the phone (`lib/image.ts`, 1600px JPEG) before upload. Author name is shared with chat (`anjung_chat_name`); edit = own posts only (caption, name, events, date; photos stay as posted; the composer in `editing` mode, `updateMoment`, realtime UPDATE re-places it); delete = own posts (device id) or Maestro/Admin.
