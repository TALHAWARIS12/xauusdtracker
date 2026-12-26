# Google Play Billing: setup for the website

The Android app sells **XAUUSD Tracker Pro** through Google Play. The website verifies every
purchase with Google and sets the user as Pro. Nothing is trusted from the app except the
purchase token.

## What was added (branch `play-billing`)

| Part | File |
|---|---|
| Google API client (service account, no new npm package) | `lib/google-play.ts` |
| Writes the result into `Subscription` / `Payment` | `lib/google-play-sync.ts` |
| App calls this after a purchase and on "Restore purchases" | `POST /api/play/verify` |
| Google real-time notifications (renew, cancel, refund) | `POST /api/webhooks/google-play?secret=...` |
| Delete account (password re-checked) | `POST /api/account/delete` |
| Public deletion page for Google Play | `/delete-account` |
| Terms and Privacy updated for Google Play and deletion | `app/terms`, `app/privacy` |
| Tests | `tests/google-play.test.ts` |

Product in Play Console: subscription ID `xau_pro`, base plans `monthly` ($48) and `yearly` ($188).

## 1. Database change (one time, additive, safe)

Two additions in `prisma/schema.prisma`:
`GOOGLE_PLAY` in `enum SubscriptionSource` and `Subscription.googlePurchaseToken` (unique, optional).
There is no `prisma/migrations` folder in this repo, so apply with:

```
npx prisma db push
```

Take a Neon backup (or branch) first. Deploy the code **after** the push, not before.

## 2. Google Cloud and Play Console (owner of the Play account)

1. Google Cloud Console > create or pick a project > enable **Google Play Android Developer API**.
2. IAM > Service accounts > create `play-billing` > Keys > Add key > JSON. Keep the file private.
3. Play Console > **Users and permissions** > Invite new users > paste the service account email.
   App permissions: this app. Account permissions: **View financial data** and **Manage orders and subscriptions**.
   (It can take up to a few hours before Google accepts the new account.)
4. Pub/Sub: create a topic, e.g. `play-rtdn`. Give `google-play-developer-notifications@system.gserviceaccount.com`
   the **Pub/Sub Publisher** role on the topic.
5. Pub/Sub > create a **Push** subscription on that topic with endpoint
   `https://www.xauusdtracker.com/api/webhooks/google-play?secret=<GOOGLE_PLAY_RTDN_SECRET>`.
6. Play Console > the app > Monetize with Play > Monetization setup > **Real-time developer notifications**:
   topic name `projects/<project-id>/topics/play-rtdn` > Send test notification.

## 3. Vercel environment variables

| Name | Value |
|---|---|
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | the whole JSON key file, as one line |
| `GOOGLE_PLAY_PACKAGE_NAME` | `com.xautracker.xau_tracker` (optional, this is the default) |
| `GOOGLE_PLAY_RTDN_SECRET` | a long random string (same one used in the push URL) |

Never commit these. `.env.example` only has empty placeholders.

## 4. How access is decided

| Google state | Pro? |
|---|---|
| ACTIVE, IN_GRACE_PERIOD | Yes, until `expiryTime` |
| CANCELED | Yes, until the already paid `expiryTime` |
| ON_HOLD, PAUSED, EXPIRED, PENDING | No |

If a user also paid on the website for a longer period, Google sync never shortens it.
Existing daily cron `revoke-expired-subscriptions` keeps working because `currentPeriodEnd` is set.

## 5. Known limits (decide later)

- Referral commission is **not** paid for Google Play purchases (the existing code pays it
  only on website payments).
- `Payment.amount` for Google rows is the list price in USD, not what Google actually
  charged after tax or local currency.
- Deleting an account does not cancel a Google Play subscription (the page tells the user to cancel it first).
