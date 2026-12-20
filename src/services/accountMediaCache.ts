import AsyncStorage from '@react-native-async-storage/async-storage';

/** The previous account's downloaded photos and old sharing previews are device-only caches. */
export async function clearAccountMediaCache(): Promise<void> {
  await Promise.allSettled([
    AsyncStorage.removeItem('@gruntz_last_workout'),
    AsyncStorage.removeItem('@gruntz_plan_followers'),
    import('expo-image').then(({ Image }) => Promise.all([Image.clearMemoryCache(), Image.clearDiskCache()])),
  ]);
}
