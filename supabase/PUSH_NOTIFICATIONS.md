# Browser push notifications

SIDF sends browser push notifications to devices whose users have signed in and enabled notifications. Users must grant browser permission; a registered account alone is not sufficient. The site must be served over HTTPS (localhost is also supported for development).

## 1. Generate VAPID keys

Generate a VAPID key pair on a trusted machine:

```powershell
npx --yes web-push generate-vapid-keys
```

Keep the private key secret. Never commit it or put it in browser code.

## 2. Configure the Supabase database

Apply `migrations/20261024000000_push_subscriptions.sql` to the SIDF Supabase project using the SQL Editor in the Supabase dashboard, or link the Supabase CLI to the project and run `supabase db push`.

The migration creates the RLS-protected device subscription table and the service-role-only idempotency table used to avoid sending duplicate broadcasts for a post.

## 3. Configure the site and Edge Function

Set the generated public key in `js/supabase-config.js`:

```js
window.SIDF_VAPID_PUBLIC_KEY = "YOUR_VAPID_PUBLIC_KEY";
```

Set these Edge Function secrets in the Supabase dashboard:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT` (for example, `mailto:admin@example.com`)
- `SIDF_SITE_URL` (the production HTTPS origin, without a path)

Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to the Edge Function runtime. Then deploy the function:

```powershell
supabase login
supabase link --project-ref obgtegxfcrgvyqmqwbaq
supabase functions deploy notify-new-post
```

JWT verification is enabled in `config.toml` and must remain enabled. After the database, function, public key, and site are deployed, signed-in users receive an opt-in prompt; they can also enable alerts from the notifications dropdown.

## Delivery behavior

The function sends a push for each newly created post to all stored browser subscriptions. Expired subscriptions are removed. Push delivery is best-effort: browsers may delay or suppress notifications, and users can revoke permission at any time. New subscribers receive future post alerts, not notifications for posts created before they subscribed.
