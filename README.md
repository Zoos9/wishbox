# Wishbox

Private family wish lists. Wish big. Spoil nothing.

Everyone in the family keeps a list. Everyone else can quietly claim gifts
("Planned" / "Bought") so nobody doubles up, and the list owner never sees
any of it. Kids get parent-managed lists. Group gifts let one person organize
and others chip in (no payments in the app).

**App:** https://zoos9.github.io/wishbox/

## How it's built

- `src/`: React + Vite PWA, hosted on GitHub Pages, installable on iPhone and Android.
- `supabase/migrations/`: the database and its row-level security rules.
  The "surprise shield" lives in `can_see_claims_as()`: claims and group gifts
  are hidden by the server from the person the wish is for.
- `supabase/tests/surprise_shield_test.sql`: checks where family members try
  to peek and must fail. Runs on every push (see `.github/workflows/deploy.yml`),
  and again against the live database after each deploy, always rolled back.
- `supabase/functions/account/`: makes logins (username + PIN) and resets PINs.
- `supabase/functions/name-gift/`: names a present from a photo for the thank-you
  list, using Claude. Stops at $1 a day for the whole app. Without its key the app
  works the same and parents type the names.
- `supabase/functions/unfurl/`: reads a product link for its name, photo and price.
  Stores that block it fall back to typing the details in.
- Sign-in is a username + 6-digit PIN, no email. Accounts are made by the
  `account` edge function from a family invite link; family admins can reset
  a forgotten PIN in the app.

## Setup secrets (GitHub → Settings → Secrets → Actions)

| Secret | What |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | Supabase personal access token |
| `SUPABASE_DB_PASSWORD` | Database password of the `wishbox` project |

Photo naming needs one more secret, set in Supabase (not GitHub) under Edge
Functions > Secrets: `ANTHROPIC_API_KEY`, a key from platform.claude.com.

Pages source must be set to **GitHub Actions**.

## Local development

```sh
npm install
npm run dev        # http://localhost:5173/wishbox/
```

Run the shield tests on a local Postgres:

```sh
psql -f supabase/tests/local_stub.sql
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -f "$f"; done
psql -v ON_ERROR_STOP=1 -f supabase/tests/surprise_shield_test.sql
```
