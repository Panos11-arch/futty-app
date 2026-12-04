import './mocks';

import { fireEvent, render, screen } from '@testing-library/react-native';
import { Modal, StyleSheet, Text } from 'react-native';

import { PopupModal } from '@/components/popup-modal';
import { loadWithFile } from '@/components/ui/test-utils';
import { WizardModal } from '@/components/wizard-modal';

import { CASES, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

// React Native's Modal is slow to load on a cold cache: load it with the file.
loadWithFile(Modal);

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

function Wizard(props: Partial<React.ComponentProps<typeof WizardModal>>) {
  return (
    <WizardModal
      visible
      title="vs Lions"
      stepIndex={1}
      stepCount={3}
      stepName="Time"
      onBack={jest.fn()}
      onContinue={jest.fn()}
      {...props}>
      <Text>Step body</Text>
    </WizardModal>
  );
}

describe('WizardModal', () => {
  it('shows progress as step pills and "Step 2 of 3" (R4c)', async () => {
    const view = await render(<Wizard />);
    expect(screen.getByTestId('wizard-step').props.accessibilityLabel).toBe('Step 2 of 3 · Time');
    // R4c: the steps as pills; the current one is filled with its name.
    expect(screen.getByText('Time')).toBeTruthy();
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    const { paletteFor, radius } = jest.requireActual<typeof import('@/constants/futty-theme')>('@/constants/futty-theme');
    expect(StyleSheet.flatten(screen.getByTestId('wizard-step-1').props.style)).toMatchObject({
      borderRadius: radius.pill,
      backgroundColor: paletteFor('light').selectedFill,
    });
    expect(StyleSheet.flatten(screen.getByTestId('wizard-step-0').props.style).backgroundColor).toBe(paletteFor('light').green);
    expect(screen.getByText('vs Lions')).toBeTruthy();
    expect(view.toJSON()).toMatchSnapshot();
  });

  it('Back and Continue call their handlers', async () => {
    const onBack = jest.fn();
    const onContinue = jest.fn();
    await render(<Wizard onBack={onBack} onContinue={onContinue} continueLabel="Propose to opponent" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Propose to opponent' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['disabled', { continueDisabled: true }],
    ['busy', { continueBusy: true }],
  ])('Continue does nothing while %s, as before', async (_, props) => {
    const onContinue = jest.fn();
    await render(<Wizard onContinue={onContinue} {...props} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(onContinue).not.toHaveBeenCalled();
  });
});

describe('PopupModal', () => {
  it('renders title, body and footer; Close and Back call their handlers', async () => {
    const onClose = jest.fn();
    const onBack = jest.fn();
    const view = await render(
      <PopupModal visible title="Select country" onClose={onClose} onBack={onBack} footer={<Text>Footer</Text>}>
        <Text>Body</Text>
      </PopupModal>
    );
    expect(screen.getByText('Select country')).toBeTruthy();
    expect(screen.getByText('Body')).toBeTruthy();
    expect(screen.getByText('Footer')).toBeTruthy();
    expect(view.toJSON()).toMatchSnapshot();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('has no Back button unless asked', async () => {
    await render(
      <PopupModal visible title="Match found" onClose={jest.fn()}>
        <Text>Body</Text>
      </PopupModal>
    );
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });
});

// R4c part B: the matchmaking wizard in light and dark, 100% and 200% (slider and phone).
describe('WizardModal at every text size (R4c)', () => {
  it.each(CASES)('%s, %s: step pills; Continue is the one full-width action at the bottom', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(<Wizard continueLabel="Continue" />, scheme, slider, phone);
    expect(StyleSheet.flatten(screen.getByTestId('wizard-step-1').props.style)).toMatchObject({ backgroundColor: p.selectedFill });
    expect(screen.getByText('Time').props.numberOfLines).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByRole('button', { name: 'Continue' }).props.style).alignSelf).toBe('stretch');
  });
});
