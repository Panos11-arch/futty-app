import { fireEvent, render, screen } from '@testing-library/react-native';

import { ContactForm } from '@/components/venue/contact-view';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));

describe('ContactForm (S5: the venue page\'s Call and Website)', () => {
  it('shows what\'s saved, and saves what staff type; the server\'s version is shown back', async () => {
    const onSave = jest.fn().mockResolvedValue({
      saved: { phone: '+357 25 123456', website: 'https://arena.example.com', google_review_url: null, email: null },
      error: null,
    });
    await render(<ContactForm initial={{ phone: '+357 25 000000', website: null, google_review_url: null, email: null }} onSave={onSave} />);
    expect(screen.getByTestId('venue-contact-phone').props.value).toBe('+357 25 000000');
    expect(screen.getByTestId('venue-contact-website').props.value).toBe('');
    await fireEvent.changeText(screen.getByTestId('venue-contact-phone'), '+357 25 123456');
    await fireEvent.changeText(screen.getByTestId('venue-contact-website'), 'arena.example.com');
    await fireEvent.press(screen.getByTestId('venue-contact-save'));
    expect(onSave).toHaveBeenCalledWith('+357 25 123456', 'arena.example.com', '', '');
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(screen.getByTestId('venue-contact-website').props.value).toBe('https://arena.example.com');
  });

  it('a refusal is shown in words, and nothing is lost', async () => {
    const onSave = jest.fn().mockResolvedValue({ saved: null, error: 'Check the phone number and try again.' });
    await render(<ContactForm initial={{ phone: null, website: null, google_review_url: null, email: null }} onSave={onSave} />);
    await fireEvent.changeText(screen.getByTestId('venue-contact-phone'), 'abc');
    await fireEvent.press(screen.getByTestId('venue-contact-save'));
    expect(await screen.findByText('Check the phone number and try again.')).toBeTruthy();
    expect(screen.getByTestId('venue-contact-phone').props.value).toBe('abc');
  });

  it('N3: staff add the Google review link players see after rating a game', async () => {
    const onSave = jest.fn().mockResolvedValue({
      saved: { phone: null, website: null, google_review_url: 'https://g.page/r/arena/review', email: null },
      error: null,
    });
    await render(
      <ContactForm initial={{ phone: null, website: null, google_review_url: 'https://g.page/r/old', email: null }} onSave={onSave} />,
    );
    const field = screen.getByTestId('venue-contact-google-review');
    expect(field.props.value).toBe('https://g.page/r/old');
    expect(screen.getByText('Google review link')).toBeTruthy();
    await fireEvent.changeText(field, 'g.page/r/arena/review');
    await fireEvent.press(screen.getByTestId('venue-contact-save'));
    expect(onSave).toHaveBeenCalledWith('', '', 'g.page/r/arena/review', '');
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(screen.getByTestId('venue-contact-google-review').props.value).toBe('https://g.page/r/arena/review');
  });

  it("N3 (Panos, 5 December): a link that isn't Google's shows one line under its field, and typing clears it", async () => {
    const onSave = jest.fn().mockResolvedValue({
      saved: null,
      error: 'Only Google review links work. Copy yours from Google Maps.',
      field: 'google_review_url',
    });
    await render(<ContactForm initial={{ phone: null, website: null, google_review_url: null, email: null }} onSave={onSave} />);
    await fireEvent.changeText(screen.getByTestId('venue-contact-google-review'), 'https://example.com');
    await fireEvent.press(screen.getByTestId('venue-contact-save'));
    expect(await screen.findByText('Only Google review links work. Copy yours from Google Maps.')).toBeTruthy();
    // Under the field (its error), not a banner; what was typed stays.
    expect(screen.getByTestId('venue-contact-google-review').props.accessibilityHint).toBe('Only Google review links work. Copy yours from Google Maps.');
    expect(screen.queryByText('Saved.')).toBeNull();
    expect(screen.getAllByText('Only Google review links work. Copy yours from Google Maps.')).toHaveLength(1);
    expect(screen.getByTestId('venue-contact-google-review').props.value).toBe('https://example.com');
    await fireEvent.changeText(screen.getByTestId('venue-contact-google-review'), 'https://g.page/r/abc/review');
    expect(screen.queryByText('Only Google review links work. Copy yours from Google Maps.')).toBeNull();
  });

  describe('N1: the contact email', () => {
    const initial = {
      phone: null,
      website: null,
      google_review_url: null,
      email: 'desk@arena.example.com',
    };

    it('shows the saved email and saves what staff type', async () => {
      const onSave = jest.fn().mockResolvedValue({
        saved: { phone: null, website: null, google_review_url: null, email: 'hello@arena.example.com' },
        error: null,
      });
      await render(<ContactForm initial={initial} onSave={onSave} />);
      expect(screen.getByTestId('contact-email').props.value).toBe('desk@arena.example.com');
      expect(screen.getByText('Email')).toBeTruthy();
      await fireEvent.changeText(screen.getByTestId('contact-email'), ' hello@arena.example.com ');
      await fireEvent.press(screen.getByTestId('venue-contact-save'));
      expect(onSave).toHaveBeenCalledWith('', '', '', ' hello@arena.example.com ');
      expect(await screen.findByText('Saved.')).toBeTruthy();
      expect(screen.getByTestId('contact-email').props.value).toBe('hello@arena.example.com');
    });

    it('a bad email is one line under its field; typing clears it', async () => {
      const onSave = jest.fn().mockResolvedValue({
        saved: null,
        error: 'Check the email address and try again.',
        field: 'email',
      });
      await render(<ContactForm initial={initial} onSave={onSave} />);
      await fireEvent.changeText(screen.getByTestId('contact-email'), 'desk');
      await fireEvent.press(screen.getByTestId('venue-contact-save'));
      expect(await screen.findByText('Check the email address and try again.')).toBeTruthy();
      expect(screen.getByTestId('contact-email').props.accessibilityHint).toBe('Check the email address and try again.');
      expect(screen.getByTestId('contact-email').props.value).toBe('desk');
      await fireEvent.changeText(screen.getByTestId('contact-email'), 'desk@arena.example.com');
      expect(screen.queryByText('Check the email address and try again.')).toBeNull();
    });

    it('the weekly email switch is on Insights only (decision 7): not here', async () => {
      await render(<ContactForm initial={initial} onSave={jest.fn()} />);
      expect(screen.queryByTestId('weekly-email-switch')).toBeNull();
    });
  });
});
