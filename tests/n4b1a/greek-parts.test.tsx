// N4b-1a: the shared parts sign-up and Edit profile use, on a Greek phone:
// the phone field (its country names from flagName, also on a phone with no
// Intl.DisplayNames), and the popup and wizard shells. Their English is
// pinned by components/phone-field.test.tsx and tests/squads/shells.test.tsx.
import { fireEvent, screen } from '@testing-library/react-native';
import { Modal, Text } from 'react-native';

import { PhoneField } from '@/components/phone-field';
import { PopupModal } from '@/components/popup-modal';
import { loadWithFile } from '@/components/ui/test-utils';
import { WizardModal } from '@/components/wizard-modal';
import { COUNTRIES } from '@/lib/countries';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

loadWithFile(Modal);

const cyprus = COUNTRIES[0];

afterEach(() => i18n.changeLanguage('en'));

async function openPicker(scheme: 'light' | 'dark' = 'light', slider = 1, phoneScale = 1) {
  await show(
    <PhoneField country={cyprus} national="" onChangeCountry={jest.fn()} onChangeNational={jest.fn()} />,
    scheme,
    slider,
    phoneScale,
  );
  await fireEvent.press(screen.getByTestId('phone-field-code'));
}

describe('the phone field', () => {
  it.each(CASES)('%s, %s: in Greek', async (scheme, _label, slider, phoneScale) => {
    await i18n.changeLanguage('el');
    await openPicker(scheme, slider, phoneScale);
    expect(screen.getByLabelText('Κωδικός χώρας, Κύπρος +357')).toBeTruthy();
    expect(screen.getByLabelText('Αριθμός τηλεφώνου')).toBeTruthy();
    expect(screen.getByText('Διάλεξε χώρα')).toBeTruthy();
    expect(screen.getByLabelText('Ελλάδα +30')).toBeTruthy();
    for (const name of ['Κύπρος', 'Ελλάδα', 'Ηνωμένο Βασίλειο']) expectNotCut(name);
    expect(screen.getByLabelText('Κλείσιμο')).toBeTruthy();
    await screen.unmount();
  });

  describe('on a phone without Intl.DisplayNames (Hermes)', () => {
    const original = Intl.DisplayNames;
    beforeEach(() => {
      // @ts-expect-error: removed for this test, as on a phone that lacks it.
      delete Intl.DisplayNames;
    });
    afterEach(() => {
      Object.defineProperty(Intl, 'DisplayNames', { value: original, configurable: true, writable: true });
    });

    it('the picker still shows Cyprus, in English', async () => {
      await openPicker();
      expect(screen.getByText('Cyprus')).toBeTruthy();
      expect(screen.getByLabelText('Country code, Cyprus +357')).toBeTruthy();
      await screen.unmount();
    });

    it('and Κύπρος in Greek', async () => {
      await i18n.changeLanguage('el');
      await openPicker();
      expect(screen.getByText('Κύπρος')).toBeTruthy();
      expect(screen.getByLabelText('Κωδικός χώρας, Κύπρος +357')).toBeTruthy();
      await screen.unmount();
    });
  });
});

describe('the popup and wizard shells', () => {
  it('in Greek: back, close, the steps and Continue', async () => {
    await i18n.changeLanguage('el');
    await show(
      <PopupModal visible title="Τίτλος" onClose={jest.fn()} onBack={jest.fn()}>
        <Text>Σώμα</Text>
      </PopupModal>,
      'light',
      1,
      1,
    );
    expect(screen.getByLabelText('Πίσω')).toBeTruthy();
    expect(screen.getByLabelText('Κλείσιμο')).toBeTruthy();
    await screen.unmount();

    await show(
      <WizardModal visible title="Τίτλος" stepIndex={1} stepCount={3} stepName="Ώρα" onBack={jest.fn()} onContinue={jest.fn()}>
        <Text>Σώμα</Text>
      </WizardModal>,
      'dark',
      2,
      1,
    );
    expect(screen.getByTestId('wizard-step').props.accessibilityLabel).toBe('Βήμα 2 από 3 · Ώρα');
    expect(screen.getByText('Βήμα 2 από 3')).toBeTruthy();
    expect(screen.getByText('Συνέχεια')).toBeTruthy();
    expect(screen.getByLabelText('Πίσω')).toBeTruthy();
    await screen.unmount();
  });

  it('a caller’s own Continue words still win', async () => {
    await show(
      <WizardModal visible title="t" stepIndex={0} stepCount={2} stepName="s" continueLabel="Pay" onBack={jest.fn()} onContinue={jest.fn()}>
        <Text>b</Text>
      </WizardModal>,
      'light',
      1,
      1,
    );
    expect(screen.getByText('Pay')).toBeTruthy();
    await screen.unmount();
  });
});
