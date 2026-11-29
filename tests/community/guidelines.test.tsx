import './mocks';

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import ChildSafetyScreen from '@/app/account/child-safety';
import HelpScreen from '@/app/account/help';
import CommunityGuidelinesScreen from '@/app/community-guidelines';
import { requestGuidelines } from '@/lib/posts/guidelines-gate';
import { CHILD_SAFETY, GUIDELINES, SAFETY_EMAIL } from '@/lib/posts/guidelines';

const mockAgree = jest.fn();
jest.mock('@/lib/posts/posts', () => ({
  ...jest.requireActual('@/lib/posts/posts'),
  agreeGuidelines: () => mockAgree(),
}));

const params = (p: Record<string, string>) => {
  (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams = p;
};

beforeEach(() => {
  jest.clearAllMocks();
  params({});
  mockAgree.mockResolvedValue({ error: null });
});

describe('Words rules', () => {
  it('headings are 1 to 3 words; each point is one line of at most 10 words', () => {
    for (const section of GUIDELINES) {
      expect(section.heading.split(' ').length).toBeLessThanOrEqual(3);
      for (const p of section.points) {
        expect(p).not.toContain('\n');
        expect(p.split(' ').length).toBeLessThanOrEqual(10);
      }
    }
  });

  it('the guidelines carry the Child safety section', () => {
    expect(GUIDELINES).toContain(CHILD_SAFETY);
    expect(CHILD_SAFETY.points.join(' ')).toContain(SAFETY_EMAIL);
    expect(CHILD_SAFETY.points.join(' ')).toMatch(/zero tolerance/i);
  });
});

describe('the guidelines screen', () => {
  it('shows every heading and point, then I agree', async () => {
    await render(<CommunityGuidelinesScreen />);
    for (const s of GUIDELINES) {
      expect(screen.getByText(s.heading)).toBeTruthy();
      for (const p of s.points) expect(screen.getAllByText(p).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole('button', { name: 'I agree' })).toBeTruthy();
  });

  it('I agree stores it on the server, then lets the waiting post through', async () => {
    const waiting = requestGuidelines();
    expect(router.push).toHaveBeenCalledWith('/community-guidelines');
    await render(<CommunityGuidelinesScreen />);
    await fireEvent.press(screen.getByTestId('community-guidelines-agree'));
    expect(mockAgree).toHaveBeenCalled();
    await expect(waiting).resolves.toBe(true);
    expect(router.back).toHaveBeenCalled();
  });

  it('a failed save: one line, and the post keeps waiting', async () => {
    mockAgree.mockResolvedValue({ error: "Couldn't save. Try again." });
    let settled: boolean | null = null;
    requestGuidelines().then((v) => (settled = v));
    await render(<CommunityGuidelinesScreen />);
    await fireEvent.press(screen.getByTestId('community-guidelines-agree'));
    expect(screen.getByTestId('community-guidelines-error')).toHaveTextContent("Couldn't save. Try again.");
    await act(async () => {});
    expect(settled).toBeNull();
  });

  it('leaving without agreeing: the post is not sent', async () => {
    const waiting = requestGuidelines();
    const view = await render(<CommunityGuidelinesScreen />);
    await act(async () => view.unmount());
    await expect(waiting).resolves.toBe(false);
  });

  it('from Help: to read only, no I agree', async () => {
    params({ read: '1' });
    await render(<CommunityGuidelinesScreen />);
    expect(screen.getByText(GUIDELINES[0].heading)).toBeTruthy();
    expect(screen.queryByTestId('community-guidelines-agree')).toBeNull();
  });
});

describe('Child safety and Help', () => {
  it('Child safety: the points and the safety email', async () => {
    await render(<ChildSafetyScreen />);
    for (const p of CHILD_SAFETY.points) expect(screen.getByText(p, { exact: false })).toBeTruthy();
    expect(screen.getByText(SAFETY_EMAIL)).toBeTruthy();
  });

  it('Help opens the guidelines (to read) and Child safety', async () => {
    await render(<HelpScreen />);
    await fireEvent.press(screen.getByTestId('help-guidelines'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/community-guidelines', params: { read: '1' } });
    await fireEvent.press(screen.getByTestId('help-child-safety'));
    expect(router.push).toHaveBeenCalledWith('/account/child-safety');
  });
});
