import { contactError, fetchWeeklyEmailSettings, saveVenueContact, setEmailLanguage, setWeeklyReport } from './venue-contact';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

beforeEach(() => mockRpc.mockReset());

describe('saveVenueContact', () => {
  it('sends what staff typed; the server checks and returns what it saved', async () => {
    const saved = {
      phone: '+357 25 123456',
      website: 'https://arena.example.com',
      google_review_url: 'https://g.page/r/arena/review',
      email: 'desk@arena.example.com',
    };
    mockRpc.mockResolvedValue({ data: saved, error: null });
    expect(
      await saveVenueContact('v1', '+357 25 123456', 'arena.example.com', 'g.page/r/arena/review', ' desk@arena.example.com'),
    ).toEqual({
      saved,
      error: null,
    });
    expect(mockRpc).toHaveBeenCalledWith('set_venue_contact', {
      p_venue_id: 'v1',
      p_phone: '+357 25 123456',
      p_website: 'arena.example.com',
      p_google_review_url: 'g.page/r/arena/review',
      p_email: ' desk@arena.example.com',
    });
  });

  it('a refusal comes back in words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'invalid_phone' } });
    expect(await saveVenueContact('v1', 'abc', '', '', '')).toEqual({ saved: null, error: 'Check the phone number and try again.' });
  });
});

describe('a link that isn’t Google’s (Panos, 5 December)', () => {
  it('comes back as the review field’s own line', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'invalid_review_link' } });
    expect(await saveVenueContact('v1', '', '', 'https://example.com', '')).toEqual({
      saved: null,
      error: 'Only Google review links work. Copy yours from Google Maps.',
      field: 'google_review_url',
    });
  });

  it('other refusals have no field', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'invalid_website' } });
    expect((await saveVenueContact('v1', '', 'x', '', '')).field).toBeUndefined();
  });

  it('the line is one sentence pair of at most 10 words', () => {
    expect(contactError('invalid_review_link').split(' ').length).toBeLessThanOrEqual(10);
  });
});

describe('contactError', () => {
  it('says what happened and what to do', () => {
    expect(contactError('invalid_website')).toBe('Check the website address and try again.');
    expect(contactError('invalid_review_link')).toBe('Only Google review links work. Copy yours from Google Maps.');
    expect(contactError('not_venue_staff')).toBe('Only this venue’s staff can change this.');
    expect(contactError('anything else')).toBe('Something went wrong. Try again.');
  });
});

describe('N1: the contact email and the weekly email', () => {
  it('a bad email comes back as the email field’s own line', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'invalid_email' } });
    expect(await saveVenueContact('v1', '', '', '', 'desk')).toEqual({
      saved: null,
      error: 'Check the email address and try again.',
      field: 'email',
    });
  });

  it('reads the email and the switch from the staff-only settings', async () => {
    mockRpc.mockResolvedValue({
      data: { email: 'desk@arena.example.com', weekly_report_on: false, email_language: 'en' },
      error: null,
    });
    expect(await fetchWeeklyEmailSettings('v1')).toEqual({
      email: 'desk@arena.example.com',
      weekly_report_on: false,
      email_language: 'en',
    });
    expect(mockRpc).toHaveBeenCalledWith('venue_weekly_email_settings', { p_venue_id: 'v1' });
  });

  it('a refused read throws its words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_venue_staff' } });
    await expect(fetchWeeklyEmailSettings('v1')).rejects.toThrow('Only this venue’s staff can change this.');
  });

  it('turns the weekly email on or off', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    expect(await setWeeklyReport('v1', false)).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('set_venue_weekly_report', { p_venue_id: 'v1', p_on: false });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_venue_staff' } });
    expect(await setWeeklyReport('v1', true)).toBe('Only this venue’s staff can change this.');
  });
});

describe('N4c-2a: the weekly email’s language (decision 4, Panos, 8 December)', () => {
  it('reads Greek when the server says so, and when it says nothing (its default)', async () => {
    mockRpc.mockResolvedValue({ data: { email: null, weekly_report_on: true, email_language: 'el' }, error: null });
    expect((await fetchWeeklyEmailSettings('v1')).email_language).toBe('el');
    mockRpc.mockResolvedValue({ data: { email: null, weekly_report_on: true }, error: null });
    expect((await fetchWeeklyEmailSettings('v1')).email_language).toBe('el');
  });

  it('saves the language for that venue; the server checks the caller is its staff', async () => {
    mockRpc.mockResolvedValue({ data: 'en', error: null });
    expect(await setEmailLanguage('v1', 'en')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('set_venue_email_language', { p_venue_id: 'v1', p_language: 'en' });
  });

  it('a refusal comes back in words', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'not_venue_staff' } });
    expect(await setEmailLanguage('v1', 'el')).toBe('Only this venue’s staff can change this.');
    mockRpc.mockResolvedValue({ data: null, error: { message: 'invalid_setting' } });
    expect(await setEmailLanguage('v1', 'el')).toBe('Something went wrong. Try again.');
  });
});
