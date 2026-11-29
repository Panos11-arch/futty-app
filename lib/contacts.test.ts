// Fix (29 November): reading contacts asks the OS only when it still can;
// after "Don't Allow" on iOS it reports canAskAgain false so the screen can
// send the person to Settings. iOS 18 limited access is "granted".
import * as Contacts from 'expo-contacts';

import { contactsPermissionGranted, matchContacts, readDeviceContacts } from '@/lib/contacts';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('expo-contacts', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn(),
  Fields: { PhoneNumbers: 'phoneNumbers' },
}));

const getPermissions = Contacts.getPermissionsAsync as jest.Mock;
const requestPermissions = Contacts.requestPermissionsAsync as jest.Mock;
const getContacts = Contacts.getContactsAsync as jest.Mock;

const perm = (status: string, canAskAgain: boolean, accessPrivileges = status === 'granted' ? 'all' : 'none') => ({
  status,
  granted: status === 'granted',
  canAskAgain,
  expires: 'never',
  accessPrivileges,
});

const phoneBook = [
  { id: 'c1', name: 'Ann', phoneNumbers: [{ number: '+35799000001' }] },
  { id: 'c2', name: 'No Phone', phoneNumbers: [] },
  { id: 'c3', name: 'Bea', phoneNumbers: [{ number: '+35799000002' }, { number: undefined }] },
];

beforeEach(() => {
  jest.clearAllMocks();
  getContacts.mockResolvedValue({ data: phoneBook });
});

describe('readDeviceContacts', () => {
  it('already allowed: reads name and phone numbers without asking', async () => {
    getPermissions.mockResolvedValue(perm('granted', true));
    const result = await readDeviceContacts();
    expect(requestPermissions).not.toHaveBeenCalled();
    expect(getContacts).toHaveBeenCalledWith({ fields: ['phoneNumbers'] });
    expect(result).toEqual({
      status: 'granted',
      contacts: [
        { id: 'c1', name: 'Ann', phoneNumbers: ['+35799000001'] },
        { id: 'c3', name: 'Bea', phoneNumbers: ['+35799000002'] },
      ],
    });
  });

  it('iOS limited access counts as allowed and reads only the contacts it gives', async () => {
    getPermissions.mockResolvedValue(perm('granted', true, 'limited'));
    getContacts.mockResolvedValue({ data: [phoneBook[0]] });
    const result = await readDeviceContacts();
    expect(requestPermissions).not.toHaveBeenCalled();
    expect(result).toEqual({ status: 'granted', contacts: [{ id: 'c1', name: 'Ann', phoneNumbers: ['+35799000001'] }] });
  });

  it('not asked yet: asks, and reads when the person allows', async () => {
    getPermissions.mockResolvedValue(perm('undetermined', true));
    requestPermissions.mockResolvedValue(perm('granted', true));
    const result = await readDeviceContacts();
    expect(requestPermissions).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('granted');
  });

  it('denied but the OS can ask again: asks, and reports it can ask again', async () => {
    getPermissions.mockResolvedValue(perm('denied', true));
    requestPermissions.mockResolvedValue(perm('denied', true));
    expect(await readDeviceContacts()).toEqual({ status: 'denied', canAskAgain: true });
    expect(requestPermissions).toHaveBeenCalledTimes(1);
    expect(getContacts).not.toHaveBeenCalled();
  });

  it('asked and refused right now with no second chance: reports it cannot ask again', async () => {
    getPermissions.mockResolvedValue(perm('undetermined', true));
    requestPermissions.mockResolvedValue(perm('denied', false));
    expect(await readDeviceContacts()).toEqual({ status: 'denied', canAskAgain: false });
  });

  it('denied and the OS will not ask again: never asks, never reads', async () => {
    getPermissions.mockResolvedValue(perm('denied', false));
    expect(await readDeviceContacts()).toEqual({ status: 'denied', canAskAgain: false });
    expect(requestPermissions).not.toHaveBeenCalled();
    expect(getContacts).not.toHaveBeenCalled();
  });
});

describe('contactsPermissionGranted', () => {
  it('true when allowed (all or limited), false otherwise; never asks', async () => {
    getPermissions.mockResolvedValueOnce(perm('granted', true));
    expect(await contactsPermissionGranted()).toBe(true);
    getPermissions.mockResolvedValueOnce(perm('granted', true, 'limited'));
    expect(await contactsPermissionGranted()).toBe(true);
    getPermissions.mockResolvedValueOnce(perm('denied', false));
    expect(await contactsPermissionGranted()).toBe(false);
    expect(requestPermissions).not.toHaveBeenCalled();
  });
});

describe('matchContacts', () => {
  it('splits matched from unmatched by phone number', async () => {
    mockRpc.mockResolvedValue({ data: [{ phone_number: '+35799000001', profile_id: 'p1', username: 'ann' }], error: null });
    const ann = { id: 'c1', name: 'Ann', phoneNumbers: ['+35799000001'] };
    const bea = { id: 'c3', name: 'Bea', phoneNumbers: ['+35799000002'] };
    const result = await matchContacts([ann, bea]);
    expect(mockRpc).toHaveBeenCalledWith('match_contacts_by_phone', { p_phone_numbers: ['+35799000001', '+35799000002'] });
    expect(result).toEqual({
      matched: [{ ...ann, match: { profileId: 'p1', username: 'ann' } }],
      unmatched: [{ ...bea, match: null }],
      error: null,
    });
  });

  it('no numbers: no server call', async () => {
    expect(await matchContacts([])).toEqual({ matched: [], unmatched: [], error: null });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('a server error comes back as an error', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const result = await matchContacts([{ id: 'c1', name: 'Ann', phoneNumbers: ['1'] }]);
    expect(result.error).toEqual({ message: 'boom' });
  });
});
