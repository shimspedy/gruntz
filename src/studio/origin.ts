import { Platform } from 'react-native';

export const studioRoot = Platform.OS === 'ios' ? 'gruntzstudio://localhost/' : 'https://appassets.androidplatform.net/';
export const studioIndex = studioRoot + 'index.html';
export const isStudioDocument = (url: string) => url.split('#')[0] === studioIndex;

export const guestId = (id?: string) => 'local-' + (id || 'device');
