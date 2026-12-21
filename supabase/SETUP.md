# Accounts: setting up Supabase

CircuitNest saves projects online with Supabase. The app already has the Project URL and the publishable key in `src/site.ts`.
These steps are done once in the Supabase dashboard (and once on GitHub for "Continue with GitHub").

Never put the **secret / service_role key** or the **database password** in the app or send them to anyone.

## 1. The database table (2 minutes)

1. Supabase → your project → **SQL Editor** → **New query**.
2. Paste everything from [`schema.sql`](schema.sql) and press **Run**. It should say "Success. No rows returned".

This makes the `projects` table, the rules that let each person reach only their own projects, a limit of 300 projects per person,
and the function behind "Delete my account".

## 2. Where the login may come back to

**Authentication → URL Configuration**

- **Site URL:** `http://localhost:5173` for now. When the site is public, change it to the public address, e.g. `https://circuitnest.vercel.app`.
- **Redirect URLs:** add `http://localhost:5173/**`, and later the public address with `/**` at the end.

## 3. Continue with GitHub (5 minutes)

1. On GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App** (github.com/settings/developers).
   - **Application name:** CircuitNest
   - **Homepage URL:** `http://localhost:5173` (change it to the public address later)
   - **Authorization callback URL:** `https://cfudtlfxsfrfxhhsfebx.supabase.co/auth/v1/callback`
   - Leave "Enable Device Flow" off. Press **Register application**.
2. Copy the **Client ID**. Press **Generate a new client secret** and copy the secret.
3. In Supabase: **Authentication → Sign In / Providers → GitHub** → switch it on, paste the Client ID and the Client Secret → **Save**.

The client secret stays in Supabase only. Do not paste it anywhere else.

## 4. The login email shows a code too (recommended, 2 minutes)

People often read their email on a phone. The link logs in only the browser where they asked for it, so the email should also show a code
they can type on the computer.

**Authentication → Emails → Templates.** In both **Magic Link** and **Confirm signup**, add this line under the link, then **Save**:

```html
<p>Or type this code in CircuitNest: <strong>{{ .Token }}</strong></p>
```

## Before the public launch

- Supabase's own email sender only sends a few emails per hour. Connect an email service under **Authentication → Emails → SMTP Settings**
  (for example Resend or Brevo, both have a free plan) and send from your own address.
- On the free plan a project sleeps after a week without visitors; open the dashboard and press **Restore** to wake it.
