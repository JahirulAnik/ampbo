# Accounts: setting up Supabase

Diodebench saves projects online with Supabase. The app already has the Project URL and the publishable key in `src/site.ts`.
These steps are done once in the Supabase dashboard (and once on GitHub for "Continue with GitHub").

Never put the **secret / service_role key** or the **database password** in the app or send them to anyone.

## 1. The database table (2 minutes)

1. Supabase → your project → **SQL Editor** → **New query**.
2. Paste everything from [`schema.sql`](schema.sql) and press **Run**. It should say "Success. No rows returned".

This makes the `projects` table, the rules that let each person reach only their own projects, a limit of 300 projects per person,
and the function behind "Delete my account".

## 2. Where the login may come back to

**Authentication → URL Configuration**

- **Site URL:** `https://diodebench.vercel.app`
- **Redirect URLs:** `https://diodebench.vercel.app/**` (the website) and `http://localhost:5173/**` (your computer, for working on the code).
  Login works only from the addresses in this list. With a new domain, add it here too.

## 3. Continue with GitHub (5 minutes)

1. On GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App** (github.com/settings/developers).
   - **Application name:** Diodebench
   - **Homepage URL:** `https://diodebench.vercel.app`
   - **Authorization callback URL:** `https://cfudtlfxsfrfxhhsfebx.supabase.co/auth/v1/callback`
   - Leave "Enable Device Flow" off. Press **Register application**.
2. Copy the **Client ID**. Press **Generate a new client secret** and copy the secret.
3. In Supabase: **Authentication → Sign In / Providers → GitHub** → switch it on, paste the Client ID and the Client Secret → **Save**.

The client secret stays in Supabase only. Do not paste it anywhere else.

## 4. Login by email (once, about 15 minutes)

Supabase's own email sender is only for trying things out: it writes to nobody except the members of the Supabase project, and sends
two emails per hour. For everyone else an email service sends the login emails. Diodebench uses **Resend** (the free plan has room for
3,000 emails a month and 100 a day).

**a) Your sender address at Resend**

1. Make an account on [resend.com](https://resend.com).
2. **Domains → Add domain:** a name under your own domain, for example `diodebench.example.com`. Region: Ireland.
3. Resend shows a few DNS records. If your domain is managed by Cloudflare, **Sign in to Cloudflare** adds them for you; otherwise
   copy them to the DNS settings of your domain. After a few minutes the domain says **Verified**.
4. Leave **Click tracking** and **Open tracking** off. They change the login link, and the privacy page promises emails without tracking.

**b) Connect Resend with Supabase**

1. In Resend: **Settings → Integrations → Connect to Supabase**. Choose the Diodebench project and your domain, press **Add API Key**,
   sender name `Diodebench`, sender address for example `login@diodebench.example.com`, then **Configure SMTP Integration**.
   - By hand instead: Supabase → **Authentication → Emails → SMTP Settings**. Host `smtp.resend.com`, port `465`, username `resend`,
     password: a Resend API key with "Sending access" only. The key stays in Supabase; do not paste it anywhere else.
2. In Supabase: **Authentication → Rate Limits** → emails per hour: `100`. It starts at 30, too few for a school class.

**c) The text of the email**

In Supabase: **Authentication → Emails → Templates**. Do the same in both **Confirm sign up** (for people who are new) and
**Magic link or OTP** (for everyone who was here before), then **Save**:

- **Subject:** `{{ .Token }} is your Diodebench login code`
- **Body:** everything from [`login-email.html`](login-email.html)

The link in this email works in every browser, also on another device. The normal link of Supabase works only in the browser that asked
for it, and mail programs that check links can use it up before the person clicks.

**d) Switch it on and try it**

The login window shows the email field only when `emailLogin` in `src/site.ts` is `true`. Switch it on and try it on your computer
first (`npm run dev`): log in with an address that has no account yet, once with the link and once with the code. Look in the spam
folder too. When both work, put it on the website.

## Good to know

- **Supabase → Logs → Auth** and **Resend → Emails** show what happened to a login email.
- On the free plan a project sleeps after a week without visitors; open the dashboard and press **Restore** to wake it.
