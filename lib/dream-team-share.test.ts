import { Platform, Share } from 'react-native';
import * as Sharing from 'expo-sharing';
import { captureRef } from 'react-native-view-shot';

import { SHARE_TEAM_FAILED, shareDreamTeam } from './dream-team-share';

jest.mock('react-native-view-shot', () => ({ captureRef: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

const ref = { current: null };
const capture = captureRef as jest.Mock;
const available = Sharing.isAvailableAsync as jest.Mock;
const shareAsync = Sharing.shareAsync as jest.Mock;
let share: jest.SpyInstance;
const setOS = (os: 'ios' | 'android') => Object.defineProperty(Platform, 'OS', { get: () => os, configurable: true });

beforeEach(() => {
  jest.clearAllMocks();
  capture.mockResolvedValue('file:///team.png');
  share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
});

it('iPhone: the image with the link', async () => {
  setOS('ios');
  await expect(shareDreamTeam(ref, 'https://futty.app/p/ann/dream/5')).resolves.toEqual({ status: 'shared' });
  expect(capture).toHaveBeenCalledWith(ref, { format: 'png', quality: 1, result: 'tmpfile' });
  expect(share).toHaveBeenCalledWith({ url: 'file:///team.png', message: 'https://futty.app/p/ann/dream/5' });
});

it('iPhone, a minor: the image only (A5)', async () => {
  setOS('ios');
  await shareDreamTeam(ref, null);
  expect(share).toHaveBeenCalledWith({ url: 'file:///team.png' });
});

it('Android: the image through the share menu', async () => {
  setOS('android');
  available.mockResolvedValue(true);
  await expect(shareDreamTeam(ref, 'https://futty.app/p/ann/dream/5')).resolves.toEqual({ status: 'shared' });
  expect(shareAsync).toHaveBeenCalledWith('file:///team.png', { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Share team' });
  expect(share).not.toHaveBeenCalled();
});

it('Android with no file sharing: the link as text, or an error for a minor', async () => {
  setOS('android');
  available.mockResolvedValue(false);
  await shareDreamTeam(ref, 'https://futty.app/p/ann/dream/5');
  expect(share).toHaveBeenCalledWith({ message: 'https://futty.app/p/ann/dream/5' });
  await expect(shareDreamTeam(ref, null)).resolves.toEqual({ status: 'error', message: SHARE_TEAM_FAILED });
});

it('a failed capture is one line with what to do', async () => {
  setOS('ios');
  capture.mockRejectedValue(new Error('no view'));
  await expect(shareDreamTeam(ref, null)).resolves.toEqual({ status: 'error', message: "Your team couldn't be shared. Try again." });
});
