// S18b: whether the builder offers facial hair. The server decides the age
// (my_ad_settings.under_age, from is_minor_dob); the app never works it out.
import { canPickFacialHair, describeAvatarSaveError } from '@/lib/avatar-builder';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));

beforeEach(() => mockRpc.mockReset());

describe('canPickFacialHair', () => {
  it('asks the server for the caller only', async () => {
    mockRpc.mockResolvedValue({ data: { ads_allowed: true, under_age: false }, error: null });
    await canPickFacialHair();
    expect(mockRpc).toHaveBeenCalledWith('my_ad_settings');
  });

  it('is true for an adult', async () => {
    mockRpc.mockResolvedValue({ data: { ads_allowed: true, under_age: false }, error: null });
    await expect(canPickFacialHair()).resolves.toBe(true);
  });

  it('is false for an under-18', async () => {
    mockRpc.mockResolvedValue({ data: { ads_allowed: false, under_age: true }, error: null });
    await expect(canPickFacialHair()).resolves.toBe(false);
  });

  it.each([
    ['an error', { data: null, error: { message: 'offline' } }],
    ['no data', { data: null, error: null }],
    ['no under_age', { data: { ads_allowed: true }, error: null }],
    ['an under_age that is not a boolean', { data: { under_age: 'no' }, error: null }],
  ])('is unknown (null) for %s', async (_, answer) => {
    mockRpc.mockResolvedValue(answer);
    await expect(canPickFacialHair()).resolves.toBeNull();
  });

  it('is unknown (null) when the call throws', async () => {
    mockRpc.mockRejectedValue(new Error('boom'));
    await expect(canPickFacialHair()).resolves.toBeNull();
  });
});

describe('describeAvatarSaveError', () => {
  it('turns the under-18 refusal into one line', () => {
    const line = describeAvatarSaveError('avatar_facial_hair_adults_only');
    expect(line).toBe('Facial hair is 18+. Pick None and save.');
    expect(line.split(' ').length).toBeLessThanOrEqual(10);
  });

  it('shows any other server message as it is', () => {
    expect(describeAvatarSaveError('network down')).toBe('Couldn’t save your avatar: network down');
  });
});
