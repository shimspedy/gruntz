# Gruntz Pro billing

Use the Gruntz project for both native apps, with bundle and package ID `com.gruntz.fitness`. Keep these Expo variables in the local build environment and the EAS production environment.

| Name | Value |
| --- | --- |
| `EXPO_PUBLIC_REVENUECAT_IOS_API_KEY` | Gruntz App Store public SDK key |
| `EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY` | Gruntz Google Play public SDK key |
| `EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID` | `pro` |
| `EXPO_PUBLIC_REVENUECAT_OFFERING_ID` | `default` |

Only the public SDK keys belong in Expo. Keep the server verification key in the Gruntz Edge Function environment. See [Studio services](studio-services.md).

## Products

Attach both package types to the `default` offering and both stores' products to the `pro` entitlement.

| Package | App Store product ID | Play subscription and base plan | Renewal period |
| --- | --- | --- | --- |
| Monthly | `monthly` | `gruntz_pro:monthly` | `P1M` |
| Annual | `com.gruntz.fitness.pro.annual` | `gruntz_pro:annual` | `P1Y` |

RevenueCat also maps the legacy Play identifier `gruntz_pro` to Pro. The native paywall checks store renewal periods and displays localized prices. A custom package must match a recognized Gruntz Pro product and period. Update the custom package list in `src/services/subscription.ts` and billing tests if these IDs change.

## Access and checks

The 15-day app trial requires no payment. Guests can purchase or restore local Pro through the native paywall. Coach and Studio cloud storage require a Gruntz login and server verification. See [subscription restore](subscription-restore.md) for device transfers and the manual checkout checklist.

Run `node --test tests/billing.test.cjs tests/paywall.test.cjs tests/studio-services.test.cjs` for local checks. These tests simulate the SDK and do not place an order. For each release, check the store products and entitlement mapping separately from the on-device offering, checkout and restore flows.
