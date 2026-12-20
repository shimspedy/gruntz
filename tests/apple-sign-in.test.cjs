const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoader } = require('./workout-test-utils.cjs');

function provider(os, available = async () => true) {
  const calls = [];
  const service = createLoader({
    'react-native': { Platform: { OS: os } },
    'expo-apple-authentication': {
      isAvailableAsync() { calls.push('availability'); return available(); },
      AppleAuthenticationScope: { EMAIL: 'email' },
      async signInAsync() { calls.push('sign-in'); return { identityToken: 'fixture' }; },
    },
    'expo-crypto': {
      CryptoDigestAlgorithm: { SHA256: 'sha256' },
      async getRandomBytesAsync(n) { calls.push('nonce'); return new Uint8Array(n); },
      async digestStringAsync() { return 'digest'; },
    },
    './backup': {
      async signInWithProviderToken(source) { calls.push(source); return 'signed-in'; },
    },
  })('src/services/appleSignIn.ts');
  return { calls, service };
}

test('Android hides Apple at onboarding and account restore and cannot start an Apple flow', async () => {
  const { calls, service } = provider('android');
  assert.equal(await service.appleSignInAvailable(), false);
  assert.equal(await service.signInWithApple(), 'unavailable');
  assert.deepEqual(calls, []);
});

test('iOS keeps Apple sign-in when supported and hides it on a failed availability check', async () => {
  const { calls, service } = provider('ios');
  assert.equal(await service.appleSignInAvailable(), true);
  assert.equal(await service.signInWithApple(), 'signed-in');
  assert.deepEqual(calls, ['availability', 'nonce', 'sign-in', 'apple']);
  const unsupported = provider('ios', async () => { throw Error('unavailable'); });
  assert.equal(await unsupported.service.appleSignInAvailable(), false);
});
