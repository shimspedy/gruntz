import { Alert, Platform } from 'react-native';
import { entitlementMessage, unlocks } from '../services/entitlementStatus';
import type { RestoreOutcome } from '../store/useSubscriptionStore';
import { useSubscriptionStore } from '../store/useSubscriptionStore';
import { toast } from '../ui/Toast';
import { presentRevenueCatCodeRedemption } from '../services/subscription';

/**
 * The one way a restore result is shown, so the paywall, Settings and the welcome
 * screen all say the same thing for the same state.
 */
export function showRestoreResult(outcome: RestoreOutcome, options: { onUnlocked?: () => void; retry?: () => void } = {}) {
  if (outcome === 'unavailable') {
    // Not a network problem, and retrying cannot help.
    Alert.alert('Purchases unavailable', 'In-app purchases aren’t available on this device right now, so there’s nothing to restore. Try again after updating the app.');
    return;
  }
  if (outcome === 'error') {
    const message = Platform.OS === 'android'
      ? 'Check your connection and sign in to Google Play with the account you used to buy Gruntz Pro. Then try again. Restoring is free.'
      : 'We couldn’t reach the App Store. Check your connection and try again. You won’t be charged twice.';
    Alert.alert('Restore didn’t finish', message, options.retry
      ? [{ text: 'Cancel', style: 'cancel' }, { text: 'Try again', onPress: options.retry }]
      : undefined);
    return;
  }
  const { title, body } = entitlementMessage(outcome, Platform.OS);
  const updatePayment = { text: 'Update payment', onPress: () => void useSubscriptionStore.getState().openSubscriptionManagement() };
  if (unlocks(outcome)) {
    toast(title, { icon: 'check' });
    if (outcome === 'grace') Alert.alert('Payment problem', body, [{ text: 'Not now', style: 'cancel' }, updatePayment]);
    options.onUnlocked?.();
    return;
  }
  Alert.alert(title, body, outcome === 'billing-retry' ? [{ text: 'Not now', style: 'cancel' }, updatePayment] : undefined);
}

/**
 * Opens Apple's offer-code sheet. A redeemed code reaches the store through RevenueCat's
 * customer info listener, so Pro unlocks without anything waiting here; only a sheet that
 * could not open needs a message.
 */
export async function redeemCode() {
  const result = await presentRevenueCatCodeRedemption();
  if (result === 'presented') return;
  Alert.alert(
    'Couldn’t open code redemption',
    result === 'unavailable'
      ? 'Redeem your code in the App Store instead: tap your profile picture, then Redeem Gift Card or Code.'
      : 'Try again in a moment, or redeem it in the App Store: tap your profile picture, then Redeem Gift Card or Code.',
  );
}
