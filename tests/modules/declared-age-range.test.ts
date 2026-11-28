// The age-range module (S7b's age backup): Apple's Declared Age Range on
// iOS 26+, Google Play Age Signals on Android. The JS side never trusts the
// mockNative answer blindly and always resolves, so a missing module (Expo Go, an
// older build, the web) or a mockNative failure can never block anything.
const mockNative = { requestAgeRange: jest.fn() };
let mockInstalled: typeof mockNative | null = mockNative;

jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => (name === 'FuttyDeclaredAgeRange' ? mockInstalled : null),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const load = () => require('../../modules/declared-age-range') as typeof import('../../modules/declared-age-range');

beforeEach(() => {
  jest.resetModules();
  mockNative.requestAgeRange.mockReset();
  mockInstalled = mockNative;
});

describe('requestDeclaredAgeRange', () => {
  it('asks for the age gates 14 and 18', async () => {
    mockNative.requestAgeRange.mockResolvedValue({ status: 'declined' });
    await load().requestDeclaredAgeRange();
    expect(mockNative.requestAgeRange).toHaveBeenCalledWith([14, 18]);
  });

  it('passes a shared range through', async () => {
    mockNative.requestAgeRange.mockResolvedValue({ status: 'shared', lower: 18, upper: null });
    expect(await load().requestDeclaredAgeRange()).toEqual({ status: 'shared', lower: 18, upper: null });
  });

  it('keeps an under-14 range (no lower bound)', async () => {
    mockNative.requestAgeRange.mockResolvedValue({ status: 'shared', lower: null, upper: 13 });
    expect(await load().requestDeclaredAgeRange()).toEqual({ status: 'shared', lower: null, upper: 13 });
  });

  it('a declined request stays declined', async () => {
    mockNative.requestAgeRange.mockResolvedValue({ status: 'declined' });
    expect(await load().requestDeclaredAgeRange()).toEqual({ status: 'declined' });
  });

  it('without the mockNative module (Expo Go, an older build) it is unavailable and asks nothing', async () => {
    mockInstalled = null;
    expect(await load().requestDeclaredAgeRange()).toEqual({ status: 'unavailable', reason: 'module_missing' });
  });

  it('a mockNative error resolves as unavailable instead of throwing', async () => {
    mockNative.requestAgeRange.mockRejectedValue(new Error('boom'));
    expect(await load().requestDeclaredAgeRange()).toEqual({ status: 'unavailable', reason: 'native_error' });
  });

  it('passes the mockNative reason for unavailable through', async () => {
    mockNative.requestAgeRange.mockResolvedValue({ status: 'unavailable', reason: 'ios_before_26' });
    expect(await load().requestDeclaredAgeRange()).toEqual({ status: 'unavailable', reason: 'ios_before_26' });
  });

  it.each([
    [{ status: 'shared', lower: -1, upper: null }],
    [{ status: 'shared', lower: 18.5, upper: null }],
    [{ status: 'shared', lower: 18, upper: 14 }],
    [{ status: 'shared', lower: null, upper: null }],
    [{ status: 'shared', lower: '18', upper: null }],
    [{ status: 'shared', lower: 200, upper: null }],
    [{ status: 'maybe' }],
    [null],
    ['shared'],
  ])('anything malformed (%j) is unavailable, never a range', async (answer) => {
    mockNative.requestAgeRange.mockResolvedValue(answer);
    expect(await load().requestDeclaredAgeRange()).toEqual({ status: 'unavailable', reason: 'malformed' });
  });

  it('isDeclaredAgeRangeAvailable tells whether the module is in this build', () => {
    expect(load().isDeclaredAgeRangeAvailable()).toBe(true);
    mockInstalled = null;
    jest.resetModules();
    expect(load().isDeclaredAgeRangeAvailable()).toBe(false);
  });
});
