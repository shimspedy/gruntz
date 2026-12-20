# Gruntz Studio services

The bundled training log, food diary and plan browser work without a server login. Coach, food estimates and optional Studio cloud storage use the Gruntz Supabase project. The established native Gruntz backup is separate. The new function does not read team messages, military profiles, unit names or native test scores.

## Release setup

Apply the three migrations ([services](../supabase/migrations/20261215180914_gruntz_studio_services.sql), [included share](../supabase/migrations/20261220184305_gruntz_studio_included_share.sql), [Pro names](../supabase/migrations/20261220184919_gruntz_pro_names.sql)) to the **Gruntz** project before enabling the [gruntz-pro Edge Function](../supabase/functions/gruntz-pro/index.ts). App versions up to 1.26.0 call the same function by its first name, `gruntz-studio`: keep that name deployed from the same source until those versions are retired. Use the repository root when packaging the function because it imports shared, credential-free validation and Coach modules from `studio/api`. Keep [JWT verification](https://supabase.com/docs/guides/functions/auth-headers) enabled.

Configure these function secrets in Gruntz's secret manager. Keep all server keys out of the mobile app, Expo public environment, Studio frontend and Git.

| Name | Value |
| --- | --- |
| `GRUNTZ_OPENAI_KEY` | Server credential with access to the model configured in `coach.ts` |
| `GRUNTZ_REVENUECAT_SECRET` | Gruntz RevenueCat v1 credential for [subscriber lookup](https://www.revenuecat.com/docs/api-v1/customers). Use the Gruntz SDK key. No administrative key is required. |
| `GRUNTZ_REVENUECAT_ENTITLEMENT` | The same entitlement as the Gruntz SDK, default `pro` |

Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the function environment. There is no fallback to another app's credentials. Deployment and secrets are separate from shipping an Expo build.

## Access

The native bridge captures the active Gruntz user ID and checks it before requests and after responses. Only the verified Supabase Auth user on the server selects a database row. New tables have row-level security enabled with no client grants or policies. Deleting an account cascades through the member's Studio data, purchase mappings, trial start and usage counters.

- The server permits up to 360 hours of trial access based on the earliest of the Auth account creation date, saved backup trial date and native trial start. This start can only move earlier. The existing on-device trial and subscription rules remain intact.
- After the trial, the first paid service request can show **Connect Gruntz Pro**. If the athlete accepts, the native SDK [links an existing anonymous RevenueCat customer](https://www.revenuecat.com/docs/customers/identifying-customers) to a random alias issued for that account and installation. The device key stays in SecureStore, and only its digest is stored on the server. The server looks up that alias with RevenueCat and checks the active store subscription or billing grace on every paid request. A client-supplied customer ID or Pro flag cannot authorize a request.
- The native bridge never starts a purchase, restores a purchase, changes an already identified RevenueCat customer or logs one out. A different signed-in account cannot reuse the first member's service connection. Use the original Gruntz account for that connection. A new installation still uses the existing explicit **Restore purchases** flow to recover paid access.
- Sandbox and refunded receipts do not unlock production services. A staging test of the paid flow needs a staging RevenueCat project and separate sandbox policy. The 15-day trial exercises Coach and cloud without a payment.

## Data and limits

The athlete opts into AI sharing for the named provider. Coach accepts only supported training tasks, validates the payload, and uses fixed prompts and output schemas. Food estimates accept a user-selected JPEG or a description. Both require consent, set provider storage off and exclude request data from operational logs. The military **Test prep** shortcut uses only the test, event and approximate timing the athlete selects. The athlete reviews the text before submitting. The existing Coach profile and data sharing choices continue to apply.

Studio cloud sync is off by default and opt-in per account. The server projects the snapshot to an allowlist of training, routine and diary fields and verifies both revision and write ID before replacing it. A conflict returns the current snapshot for reconciliation. An authenticated user can export or delete that cloud copy after Pro expires. No other member's data is included in those operations.

Each account has 90 requests per minute, six link requests per UTC day, 25 Coach calls and 30 meal estimates daily. A separate shared maximum limits AI calls to 1,500 per UTC day. Repair attempts count toward these limits. Failures leave local training and diary records intact.

## Local checks

Run with Node dependencies installed, Deno 2 and PostgreSQL 15 or newer. The SQL test starts a disposable database on a private Unix socket. Tests use mock providers and make no production requests.

```sh
node --test tests/studio-services.test.cjs
npm --prefix studio/frontend test -- src/components/TestPrep src/lib/gruntz-host.test.js
supabase/tests/gruntz-pro-local.sh
(cd supabase/functions/gruntz-pro && deno check --frozen index.ts && deno test --frozen service_test.ts)
```

Before release, verify the signed-in request and decline flows on native devices. Check a real Coach reply and a food estimate in staging, expired access, separate accounts on one device, two-device sync conflicts, and post-expiry export and deletion. Recheck the public privacy disclosures and store data forms for cloud data, AI input and billing identifiers before enabling services.
