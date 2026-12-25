# Smart Work Log & Salary Tracker — Template

A clean, single-file web app (`index.html`) for logging working days and
calculating salary on a paid + rolled-forward cycle. This template
contains **no one's data**: zero entries, placeholder locations, no period
labels, and **no salary-calculation details** — every money/rate assumption
ships blank (0), because every contract differs and each user enters their
own.

- **Dashboard** — period totals, salary breakdown, rolled-days count.
- **Work Log** — the sheet: the first days of each period are paid, the
  last days roll into the next period, where they become its first paid
  days. Saving a day that lands in a later period automatically opens that
  period's sheet.
- **Salary V1** — editable assumptions (basic salary, overtime multiplier,
  session/school bonuses, basis hours) with live derived rates, calculated
  from the paid days only. **Fill these in for your own contract** before
  trusting any total; they all start at 0.
- **Settings & History** — cycle length (paid days / rolled days are
  editable example defaults — change them to match your contract),
  locations, period labels, period history, JSON backup/import.
- **HR Excel export** — a formatted `.xlsx` sheet with attendance/session
  data only; it contains no salary figures.

## Using it locally (default)

Just open `index.html` in a browser, or publish this folder with GitHub
Pages. It works fully locally: data is stored in your browser
(`localStorage`) on that device only, under this template's own storage
keys. Use **Settings & History → Export JSON** for backups and to move
data between devices manually.

First steps for a new user:

1. **Settings & History** — set paid days / rolled days for your contract,
   rename the placeholder locations to your real ones, and label your
   periods if you like.
2. **Salary V1** — enter your own basic salary, overtime multiplier,
   session/school bonus amounts and basis hours.
3. **+ Add New Day** — start logging. Days are assigned to periods by date
   order automatically.

## Optional: your own cloud sync

If you want the same data on phone and laptop, connect **your own**
separate Supabase project (never share one with another app or person):

1. Create a new Supabase project for this app only. Note its **Project
   URL** and **anon/publishable key**. Never put the database password or
   `service_role` key in the app or repo.
2. In that project's **SQL Editor**, paste
   [`supabase/work_log_state.sql`](supabase/work_log_state.sql) and run it.
   It creates one `work_log_state` table with Row Level Security so each
   signed-in user can only touch their own row. Safe to re-run.
3. In `index.html`, fill in the two public values in `SUPABASE_CONFIG`
   (`url` and `anonKey`) and redeploy. The sign-in UI only appears once
   this is configured; until then the app stays local-only with a banner
   explaining that.
4. Open the site, tap **Sign in**, enter an email and password and tap
   **Create account** (confirm by email first if your project asks), then
   sign in. Your local data uploads to your cloud row on first sign-in,
   and entries/settings/assumptions sync from then on. The selected period
   and active tab stay per-device.
5. Open the same URL on your other device, sign in, and confirm the same
   entries appear.

Sync safety: every change is written to the browser immediately (offline
cache) and then upserted to the cloud. An empty or stale device can never
overwrite a non-empty cloud row; only an explicit **Import JSON** or
**Reset** may replace the cloud copy wholesale. The publishable key is
safe to publish only because Row Level Security does the isolation.

## Privacy

This template contains no personal data and no salary figures, so it is
safe to publish as a public repo. Your own entries and rates live only in
your browser, or in your own cloud project if you set one up. If you fork
this and pre-load your own data into the defaults, keep that fork private.

## Tests

```sh
node tests/run-tests.js
```

Covers period slicing (22→P1, 23→P2, 45→P3), the empty/stale overwrite
guard, sync payload shape, push behavior with a mocked backend, sign-up,
empty cloud placeholders, and that the template defaults are truly empty
(all salary assumptions 0).

## Notes

- The HR Excel export and fonts load from public CDNs, so first load and
  Excel export need internet.
- A free-tier Supabase project can pause after inactivity; if sign-in
  suddenly fails after a long break, open the project dashboard to wake it.
