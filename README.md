# Gruntz

Gruntz is an offline-first Expo / React Native fitness app built around military fitness tests. Training, logging,
XP, ranks and streaks all run on the device from bundled data; an account is optional. Private groups, backup, Coach and meal estimates require sign-in.

## How the app fits together

```mermaid
flowchart TD
  App["index.ts → App.tsx"] --> Crash["crashReporting (Sentry, loaded first)"]
  App --> Nav["RootNavigator"]
  Nav --> Onb{"Onboarded?"}
  Onb -- No --> Onboarding["Onboarding flow (restore from backup available)"]
  Onb -- Yes --> Tabs["Home · Plan · Start · Stats · Exercises"]
  Tabs --> Session["Workout session (WorkoutSessionHost)"]
  Tabs --> Stack["Stack screens: plans, programs, exercise library, run tracker,<br/>activity history, stats, backup, Health sync, Team, Paywall"]

  Session --> Stores["Zustand stores (persisted to AsyncStorage)"]
  Stack --> Stores
  Stores --> Data["Bundled content in src/data<br/>programs, workout plans, exercise library, movement cards"]

  Stores <--> Backup["Supabase: account, backup/restore"]
  Stack --> Teams["Supabase: teams, team chat, inbox"]
  Stores <--> Health["HealthKit / Health Connect sync"]
  Health <--> Watch["Apple Watch app (targets/watch)"]
  Tabs --> Studio["Training log · plans · Coach · nutrition"]
  Studio -->|completed workout summary| Stores
  Stack --> RC["RevenueCat: trial + Gruntz Pro"]
```

## Navigation

The visible navigation lives in [TabBar.jsx](studio/frontend/src/components/TabBar.jsx). Home, Plan,
Start, Stats and Exercises share the same mounted training view. The switch on Home opens Nutrition.
Training tools, the weekly schedule, Stats and Settings open native destinations through
[the tool allowlist](src/studio/tools.ts). The native navigator in
[RootNavigator.tsx](src/navigation/RootNavigator.tsx) retains the Train route for existing links.
Returning from a tool keeps the workout and diary open. A native mission can minimize to the session bar.

## Training and nutrition

Gruntz packages the FitVete training and nutrition UI in a local
[React Native WebView](https://github.com/react-native-webview/react-native-webview).
The Expo shell owns the Gruntz app IDs, subscription, account, health connections, GPS, Watch
and military assessment history. Private groups support assigned days, briefings, progress and chat.

The main library has eight starter plans and 606 Pro plans. Missions adds the original Gruntz plans
and retains earlier saved plans by ID. A scheduled mission appears on Home when no routine is due.
The native schedule is read only. The mission uses the original workout and completion rules.
Home and Stats cards can be rearranged, collapsed or hidden with Customize.

Home, Stats and History can display summaries from the local Gruntz exercise log after checking
ownership. The projection excludes imports and omits unverified or oversized logs (over 2,000 sessions).
The original records stay in Gruntz. Only new workout completions earn mission XP.
Full training logs and food diaries stay scoped to a profile. The native backup and optional diary
sync remain separate.
See [Studio services](docs/studio-services.md) for server setup and verification.

The native bundle has one copy of each video, including two extra Gruntz TRX clips. After changing
Studio, rebuild it and the native app. The pinned WebView asset hooks in `scripts/studio` serve only
bundled files and check their library anchors during installation. WebView upgrades require checking
Android main-frame message URLs, media ranges, local diary workers and iOS scheme loading again.
The software and data notices are in [LICENSE](studio/LICENSE), [NOTICE](studio/NOTICE.md) and
[the offline notices](studio/frontend/public/legal/).

## State (`src/store`)

| Store | Holds |
| --- | --- |
| `useUserStore` | Profile, settings, XP, rank, streak, completed missions, achievements |
| `useSessionStore` | The in-progress workout (sets, rest timer); writes debounced to disk |
| `useExerciseLogStore` / `useExerciseNotesStore` | Per-exercise set history and notes |
| `useProgramStore` | Selected built-in program and progress |
| `usePlanLibraryStore` | Followed library plan and completed days |
| `useRoutineStore` | User-built routines |
| `useReadinessStore` | Fitness test scores/attempts, tracked activities (routes stored as files) |
| `useChallengeStore` | Daily challenge progress |
| `useHealthStore` | Health connection and sync preferences |
| `useSubscriptionStore` | Trial window and RevenueCat entitlement |
| `useTeamInboxStore`, `useOnboardingDraftStore`, `useUiStore` | Team unread state, onboarding draft, transient UI |

Persisted stores are versioned; bumping a store's `version` needs a real `migrate`, because backups made by one
build are restored by another (`src/services/backupRestoreStores.ts`).

## Services (`src/services`)

- **Supabase** (`supabaseClient.ts`, `backup.ts`): optional email-code sign-in, full-state backup and restore,
  account deletion (edge function in `supabase/functions/delete-account`). Off when the build has no Supabase keys.
- **Teams** (`teams.ts`, `teamChat.ts`, `teamInbox.ts`): teams with Chat, Leaderboard and Members; only after sign-in.
- **Crash reporting** (`crashReporting.ts`): Sentry, off in development and without `EXPO_PUBLIC_SENTRY_DSN`;
  reports carry no personal data.
- **Billing** (`subscription.ts`): RevenueCat trial and Gruntz Pro entitlement.
- **Health** (`healthSync.ts`): imports workouts from and writes activities to HealthKit (iOS) or Health Connect
  (Android).
- **Activity tracking** (`activityTracking*.ts`): GPS run/ruck tracking, including in the background.
- **Notifications and retention** (`notifications.ts`, `retention*.ts`): reminders, rest timers, trial nudges.

## Subscriptions and restore

Gruntz Pro is tied to the Apple ID / Google account through RevenueCat, which is the
only source of truth. The app checks it at launch, live, and when it comes back to the
foreground; offline, the last confirmed answer is trusted for 72 hours. "Restore
purchases" is on the welcome screen, the paywall and in Settings. One device at a
time: the RevenueCat dashboard must use **Restore Behavior → Transfer to new App User
ID**, and a phone that loses Pro this way shows a sheet to move it back. Progress
restores separately through the optional email backup. Details, dashboard settings,
review notes and the test checklist: [docs/subscription-restore.md](docs/subscription-restore.md).

## Apple Watch

`targets/watch` is a native watchOS app (via `@bacons/apple-targets`) that records workouts into Health; the
phone imports them through Health sync.

## Website

`website/` is the marketing site, a separate Astro package with its own `package.json`.

## Development

```bash
npm ci
npm run studio:setup # locked frontend and diary dependencies
npm run studio:build # package offline files before prebuild or opening a native IDE
npm run studio:test  # component and bridge tests
npm run studio:smoke # bundled library and diary checks in isolated headless Chrome
npm start            # Expo dev server
npm run ios          # build and run on iOS
npm run android      # build and run on Android

npm run typecheck    # tsc --noEmit
npm test             # node:test suites in tests/*.test.cjs
npm run site:build   # build the website
npm run check        # typecheck + tests + site build
```

iOS layouts must work in any window size (iPhone Duo, iPhone Mirroring, iPad multitasking); see `AGENTS.md`.
