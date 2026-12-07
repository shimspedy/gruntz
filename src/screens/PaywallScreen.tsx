import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, { FadeIn, FadeInDown, interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { GRUNTZ_PRIVACY_POLICY_URL, GRUNTZ_TERMS_OF_USE_URL } from '../config/legal';
import { GRUNTZ_PRO_LABEL, GRUNTZ_TRIAL_DAYS, getDisplayedMonthlyPrice } from '../config/monetization';
import { getAccessState, getTrialDaysRemaining, useSubscriptionStore } from '../store/useSubscriptionStore';
import { useUserStore } from '../store/useUserStore';
import { Button } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Tap } from '../ui/Pressable';
import { Text } from '../ui/Text';
import { haptic } from '../ui/haptics';
import { redeemCode, showRestoreResult } from '../components/restoreResult';
import { codeRedemptionAvailable } from '../services/subscription';
import { toast } from '../ui/Toast';
import { color, font, motion, radius, space } from '../ui/tokens';
import { openExternalUrl } from '../utils/externalLinks';
import { useContentSize } from '../ui/useContentSize';
import { trackRetentionEvent } from '../services/retentionAnalytics';
import { ALWAYS_FREE, defaultPlan, paywallReason, paywallRecord, planCta, trialTimeline } from '../features/paywall';
import { testDaysUntil } from '../features/trainingFocus';

/** "$3.74/month" or "$3.74" → "$3.74 / month" */
const perMonth = (p: string) => `${p.replace(/\s*\/\s*(mo|month)\.?$/i, '')} / month`;

const BENEFITS = [
  'Daily workouts built around your goal',
  'Base Camp, Raider and Recon programs',
  'Run and ruck tracking with audio splits',
  'Ranks, streaks and daily challenges',
];

export default function PaywallScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const inOnboarding = route.name === 'OnboardingPaywall';
  const source = (route.params as { source?: string } | undefined)?.source;
  const insets = useSafeAreaInsets();
  const { width } = useContentSize();

  const trialStartedAt = useSubscriptionStore((s) => s.trialStartedAt);
  const entitlementActive = useSubscriptionStore((s) => s.entitlementActive);
  const offering = useSubscriptionStore((s) => s.currentOffering);
  const isConfigured = useSubscriptionStore((s) => s.isConfigured);
  const isLoading = useSubscriptionStore((s) => s.isLoading);
  const lastError = useSubscriptionStore((s) => s.lastError);
  const progress = useUserStore((s) => s.progress);
  const testDate = useUserStore((s) => s.profile?.fitness_test_date);
  const loadOffering = useSubscriptionStore((s) => s.loadOffering);
  const purchaseMonthly = useSubscriptionStore((s) => s.purchaseMonthly);
  const purchaseAnnual = useSubscriptionStore((s) => s.purchaseAnnual);
  const restoreAccess = useSubscriptionStore((s) => s.restoreAccess);
  const openCustomerCenter = useSubscriptionStore((s) => s.openCustomerCenter);

  const access = getAccessState({ trialStartedAt, entitlementActive });
  const trialLeft = getTrialDaysRemaining(trialStartedAt);
  const monthly = getDisplayedMonthlyPrice(offering);
  const annual = offering?.annual ?? null;
  // Null until the athlete picks: the offering loads after the first render, and the
  // default has to follow what the store actually offers.
  const [plan, setPlan] = useState<'annual' | 'monthly' | null>(null);
  const billingBusy = useRef(false);
  const wanted = plan ?? defaultPlan(!!annual, !!monthly);
  const selectedPlan = wanted === 'annual' && annual ? 'annual' : monthly ? 'monthly' : annual ? 'annual' : 'monthly';
  // The athlete's own numbers, shown once there is something to show.
  const record = access === 'subscriber' || inOnboarding ? [] : paywallRecord(progress, testDaysUntil(testDate));
  const reason = access === 'locked' ? paywallReason(source) : null;
  const remindersOn = useUserStore((s) => s.profile?.settings.notifications_enabled ?? true);
  const timeline = access === 'trial' && !inOnboarding ? trialTimeline(trialLeft, GRUNTZ_TRIAL_DAYS, remindersOn) : [];
  const store = Platform.OS === 'ios' ? 'App Store' : 'Google Play';

  useEffect(() => {
    trackRetentionEvent('paywall_viewed', { sessions: useUserStore.getState().progress.workouts_completed, source: inOnboarding ? 'onboarding' : source ?? 'app' });
    void loadOffering();
  }, [loadOffering, inOnboarding, source]);

  const dismiss = () => {
    trackRetentionEvent('paywall_closed', { sessions: useUserStore.getState().progress.workouts_completed });
    if (inOnboarding) {
      // One-way door: finishing onboarding swaps the whole navigator, so back can't return here.
      useUserStore.getState().setOnboarded(true);
      setTimeout(() => toast('Your plan is ready', { icon: 'check' }), 500);
      return;
    }
    if (navigation.canGoBack()) navigation.goBack();
  };

  const buy = async () => {
    if (billingBusy.current) return;
    billingBusy.current = true;
    try {
      const r = await (selectedPlan === 'annual' ? purchaseAnnual() : purchaseMonthly());
      trackRetentionEvent('subscription_purchase', { outcome: r, variant: selectedPlan });
      if (r === 'purchased') {
        haptic.success();
        toast(`Welcome to ${GRUNTZ_PRO_LABEL}`, { icon: 'starFill' });
        dismiss();
        return;
      }
      // A cancel is the user's own decision and needs no explanation. Everything else
      // used to be silent: the only signal was a banner further down the ScrollView,
      // below the benefits box and both plan cards, while the CTA sits in a fixed
      // footer — so on a phone the spinner just stopped and nothing visibly happened,
      // and a recoverable payment problem read as a broken app.
      if (r === 'cancelled') return;
      if (r === 'pending') {
        Alert.alert(
          'Waiting for purchase confirmation',
          'Your payment may be pending approval or your access is still being confirmed. Please do not purchase again. If payment has completed, use Restore purchases to check your membership.',
        );
        return;
      }
      haptic.error();
      if (r === 'unavailable') {
        Alert.alert(
          'Subscriptions unavailable',
          `Purchases aren't available on this device right now. If you've already subscribed, use Restore purchases — you won't be charged twice.`,
        );
        return;
      }
      Alert.alert(
        "Purchase didn't finish",
        // Read fresh: the render-time `lastError` predates this purchase attempt.
        `${useSubscriptionStore.getState().lastError ?? `We couldn't confirm the purchase with the ${store}.`} If payment completed, use Restore purchases before trying again.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Try again', onPress: () => void buy() },
        ],
      );
    } finally {
      billingBusy.current = false;
    }
  };

  const primary = async () => {
    if (access === 'subscriber') {
      const r = await openCustomerCenter();
      if (r !== 'presented') Alert.alert('Management unavailable', 'Open your subscription settings in the App Store or Google Play to manage your membership.');
      return;
    }
    // The app trial and any store introductory offer have separate terms.
    if (access === 'trial' && trialLeft > 1) {
      Alert.alert(
        `You still have ${trialLeft} free days`,
        'Your included app trial already gives you full access. Review the store’s price and billing schedule before subscribing.',
        [
          { text: `Keep my ${trialLeft} days`, style: 'cancel' },
          { text: 'Subscribe now', onPress: () => void buy() },
        ],
      );
      return;
    }
    await buy();
  };

  const restore = async () => {
    if (billingBusy.current) return;
    billingBusy.current = true;
    try {
      showRestoreResult(await restoreAccess(), { onUnlocked: dismiss, retry: () => void restore() });
    } finally {
      billingBusy.current = false;
    }
  };

  const open = async (url: string) => {
    if (!(await openExternalUrl(url))) Alert.alert('Link unavailable', 'Try again in a moment.');
  };

  const selectedPrice = selectedPlan === 'annual' && annual ? annual.priceString : monthly;
  const introDisclosure = selectedPlan === 'annual' && annual ? annual.introDisclosure : offering?.introDisclosure;
  const ctaTitle = access === 'subscriber'
    ? 'Manage membership'
    : isLoading ? 'Loading pricing…'
    : !isConfigured ? 'Purchases unavailable'
    : !offering ? 'Pricing unavailable'
    : planCta(selectedPlan);

  return (
    <View style={styles.screen}>
      <Svg style={StyleSheet.absoluteFill} width={width} height="100%">
        <Defs>
          <RadialGradient id="glow" cx="50%" cy="0%" rx="95%" ry="55%">
            <Stop offset="0" stopColor="#1F3A66" stopOpacity={0.95} />
            <Stop offset="0.55" stopColor="#0D1729" stopOpacity={0.6} />
            <Stop offset="1" stopColor="#000000" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#glow)" />
      </Svg>

      <View style={[styles.top, { paddingTop: insets.top + 6 }]}>
        <Tap feedback="opacity" hitSlop={12} onPress={dismiss} accessibilityLabel="Close" style={styles.close}>
          <Icon name="close" size={24} color={color.text} weight="medium" />
        </Tap>
      </View>

      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 200 }]} showsVerticalScrollIndicator={false}>
        <Animated.View entering={FadeInDown.duration(420).easing(motion.easeOut)}>
          <Text style={styles.title} align="center">
            {inOnboarding ? 'Unlock your custom plan' : access === 'subscriber' ? 'You’re on Gruntz Pro' : 'Unlock Gruntz Pro'}
          </Text>
          <Text variant="callout" tone="secondary" align="center" style={{ marginTop: space.sm }}>
            {access === 'trial'
              ? `${trialLeft} of ${GRUNTZ_TRIAL_DAYS} included free days left`
              : access === 'locked'
                ? `${reason ?? `Your ${GRUNTZ_TRIAL_DAYS} included days are up`}. Nothing was charged.`
                : access === 'subscriber'
                  ? 'Every program and workout is unlocked'
                  : `${GRUNTZ_TRIAL_DAYS} days of full access included`}
          </Text>
        </Animated.View>

        {record.length ? (
          <Animated.View
            entering={FadeInDown.delay(40).duration(420)}
            style={styles.record}
            accessible
            accessibilityLabel={`Your record so far: ${record.map((f) => `${f.value} ${f.label}`).join(', ')}`}
          >
            <Text variant="subhead" tone="secondary">Your record so far</Text>
            <View style={styles.figures}>
              {record.map((f, i) => (
                <View key={f.label} style={[styles.figure, i > 0 && styles.figureRule]}>
                  <Text style={[styles.figureValue, i === 0 && { color: color.accent }]} tabular numberOfLines={1} adjustsFontSizeToFit>{f.value}</Text>
                  <Text variant="footnote" tone="secondary" style={{ marginTop: space.xxs }}>{f.label}</Text>
                </View>
              ))}
            </View>
          </Animated.View>
        ) : null}

        <Animated.View entering={FadeInDown.delay(80).duration(420)} style={styles.benefits}>
          {BENEFITS.map((b) => (
            <View key={b} style={styles.benefit}>
              <View style={styles.check}>
                <Icon name="check" size={13} color="#FFFFFF" weight="bold" />
              </View>
              <Text variant="bodyMedium" style={{ flex: 1 }}>
                {b}
              </Text>
            </View>
          ))}
          {access !== 'subscriber' ? (
            <View style={styles.free}>
              <Text variant="footnote" tone="secondary">{ALWAYS_FREE}</Text>
            </View>
          ) : null}
        </Animated.View>

        {timeline.length ? (
          <Animated.View entering={FadeIn.delay(120).duration(360)} style={styles.timeline} accessible accessibilityLabel={`Your included days: ${timeline.map((step) => `${step.when}, ${step.what}`).join('. ')}`}>
            {timeline.map((step, i) => (
              <View key={step.when} style={styles.step}>
                <View style={styles.rail}>
                  <View style={[styles.dot, step.now && styles.dotNow]} />
                  {i < timeline.length - 1 ? <View style={styles.line} /> : null}
                </View>
                <View style={styles.stepBody}>
                  <Text variant="subhead" tabular style={{ color: step.now ? color.text : color.textSecondary }}>{step.when}</Text>
                  <Text variant="footnote" tone="secondary" style={{ marginTop: 2 }}>{step.what}</Text>
                </View>
              </View>
            ))}
          </Animated.View>
        ) : null}

        {access !== 'subscriber' ? (
          <Animated.View entering={FadeIn.delay(160).duration(360)} style={{ marginTop: space.xl, gap: space.md }}>
            {annual ? (
              <PlanCard
                selected={selectedPlan === 'annual'}
                onPress={() => setPlan('annual')}
                badge={annual.percentSavings ? `Save ${annual.percentSavings}%` : undefined}
                title="Yearly"
                // Guideline 3.1.2(c): the billed amount has to be the most prominent
                // price on the card; the per-month figure is derived, so it sits
                // underneath in smaller type. Swapping these got 1.8 (29) rejected.
                right={`${annual.priceString} / year`}
                subtitle={annual.pricePerMonthString ? `Equal to ${perMonth(annual.pricePerMonthString)}` : undefined}
              />
            ) : null}
            {monthly ? (
              <PlanCard selected={selectedPlan === 'monthly'} onPress={() => setPlan('monthly')} title="Monthly" right={perMonth(monthly)} />
            ) : null}
          </Animated.View>
        ) : null}

        {lastError && access !== 'subscriber' ? (
          <View style={styles.warning}>
            <Icon name="alert" size={18} color={color.flame} />
            <Text variant="footnote" tone="secondary" style={{ flex: 1 }}>
              {lastError}
            </Text>
            <Tap feedback="opacity" disabled={isLoading} onPress={() => void loadOffering()} accessibilityLabel="Retry">
              <Text variant="subhead" tone="accent">
                Retry
              </Text>
            </Tap>
          </View>
        ) : null}

        {/* Never quote a price the store has not confirmed: with no live offering
            this rendered a placeholder inside a binding auto-renew disclosure. */}
        <Text variant="caption" tone="secondary" align="center" style={styles.legal}>
          {access === 'subscriber'
            ? `Manage or cancel anytime in your ${store} account settings.`
            : !offering
            ? isLoading ? `Pricing is loading from the ${store}.` : `Subscription pricing is unavailable. Retry when connected to the ${store}.`
            : `${GRUNTZ_PRO_LABEL} is an auto-renewing ${selectedPlan === 'annual' ? 'yearly' : 'monthly'} subscription at ${selectedPrice}.${introDisclosure ? ` ${introDisclosure}` : ''} Payment is charged to your ${store} account at confirmation and renews unless cancelled at least 24 hours before the period ends. Manage or cancel anytime in account settings.`}
        </Text>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space.xs }]}>
        <Button
          title={ctaTitle}
          onPress={() => void primary()}
          loading={isLoading}
          disabled={access !== 'subscriber' && (!isConfigured || !offering)}
        />
        <View style={styles.reassure}>
          <Icon name="shieldCheck" size={16} color={color.accent} />
          <Text variant="subhead" tone="secondary">
            {selectedPlan === 'annual' ? 'Renews yearly. Cancel anytime in Settings' : 'Renews monthly. Cancel anytime in Settings'}
          </Text>
        </View>
        <View style={styles.links}>
          {/* These were bare text well under the 44pt minimum. */}
          <Tap feedback="opacity" hitSlop={12} onPress={() => void restore()} style={styles.link} accessibilityLabel="Restore purchases">
            <Text variant="footnote" tone="secondary">
              Restore
            </Text>
          </Tap>
          <Text variant="footnote" tone="quaternary">
            ·
          </Text>
          {codeRedemptionAvailable() ? (
            <>
              <Tap feedback="opacity" hitSlop={12} onPress={() => void redeemCode()} style={styles.link} accessibilityLabel="Redeem a code">
                <Text variant="footnote" tone="secondary">
                  Redeem code
                </Text>
              </Tap>
              <Text variant="footnote" tone="quaternary">
                ·
              </Text>
            </>
          ) : null}
          <Tap feedback="opacity" hitSlop={12} onPress={() => void open(GRUNTZ_TERMS_OF_USE_URL)} style={styles.link} accessibilityLabel="Terms of use">
            <Text variant="footnote" tone="secondary">
              Terms
            </Text>
          </Tap>
          <Text variant="footnote" tone="quaternary">
            ·
          </Text>
          <Tap feedback="opacity" hitSlop={12} onPress={() => void open(GRUNTZ_PRIVACY_POLICY_URL)} style={styles.link} accessibilityLabel="Privacy policy">
            <Text variant="footnote" tone="secondary">
              Privacy
            </Text>
          </Tap>
        </View>
      </View>
    </View>
  );
}

function PlanCard({
  selected,
  onPress,
  title,
  subtitle,
  right,
  badge,
}: {
  selected: boolean;
  onPress: () => void;
  title: string;
  subtitle?: string;
  right: string;
  badge?: string;
}) {
  const t = useSharedValue(selected ? 1 : 0);
  useEffect(() => {
    t.set(withTiming(selected ? 1 : 0, { duration: motion.base, easing: motion.easeOut }));
  }, [selected, t]);
  const box = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(t.get(), [0, 1], ['rgba(0,0,0,0)', '#DCEBFF']),
    borderColor: interpolateColor(t.get(), [0, 1], [color.lineStrong, color.accent]),
  }));
  const ink = selected ? '#06101F' : color.textSecondary;
  return (
    <Tap
      onPress={() => {
        haptic.selection();
        onPress();
      }}
      scaleTo={0.98}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={[title, right, subtitle].filter(Boolean).join(', ')}
    >
      <Animated.View style={[styles.plan, box]}>
        {badge ? (
          <View style={[styles.planBadge, { backgroundColor: selected ? color.accent : color.line }]}>
            <Text variant="subhead" style={{ color: '#FFFFFF', fontFamily: font.semibold }}>
              {badge}
            </Text>
          </View>
        ) : null}
        <View style={styles.planBody}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.planTitle, { color: selected ? '#06101F' : color.textSecondary }]}>{title}</Text>
            {subtitle ? (
              <Text variant="footnote" style={{ color: ink, marginTop: 2 }} tabular>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <Text variant="headline" style={{ color: ink }} tabular>
            {right}
          </Text>
        </View>
      </Animated.View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  top: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: space.md },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: space.gutter, paddingTop: space.sm },
  title: { fontFamily: font.semibold, fontSize: 28, lineHeight: 34, color: color.text, letterSpacing: -0.6 },
  benefits: {
    marginTop: space.lg,
    padding: space.lg,
    gap: 14,
    borderRadius: radius.lg,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(28,28,30,0.85)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  free: { marginTop: 2, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
  timeline: { marginTop: space.xl, paddingHorizontal: space.xxs },
  step: { flexDirection: 'row', gap: space.sm },
  rail: { width: 12, alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: color.lineStrong },
  dotNow: { backgroundColor: color.accent },
  line: { flex: 1, width: StyleSheet.hairlineWidth, minHeight: 20, marginTop: 4, backgroundColor: color.lineStrong },
  stepBody: { flex: 1, paddingBottom: space.md },
  record: { marginTop: space.lg, paddingBottom: space.xxs },
  figures: { flexDirection: 'row', marginTop: space.sm },
  figure: { flex: 1 },
  figureRule: { paddingLeft: space.md, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: color.lineStrong },
  figureValue: { fontFamily: font.bold, fontSize: 32, lineHeight: 38, color: color.text, letterSpacing: -0.6 },
  check: { width: 22, height: 22, borderRadius: 11, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  plan: { borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 2, overflow: 'hidden' },
  planBadge: { height: 30, alignItems: 'center', justifyContent: 'center' },
  planBody: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: 18 },
  planTitle: { fontFamily: font.bold, fontSize: 24 },
  warning: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: space.lg, padding: space.md, borderRadius: radius.md, backgroundColor: color.surface },
  // The auto-renew disclosure is the one block a buyer must be able to read.
  legal: { marginTop: space.lg, lineHeight: 19, fontSize: 13 },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space.md, paddingTop: space.md, backgroundColor: color.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  // Opaque on purpose: at 92% the auto-renew disclosure scrolling underneath ghosted through the button and links.
  reassure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14 },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', columnGap: 10, marginTop: 10 },
});
