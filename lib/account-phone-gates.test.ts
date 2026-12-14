// Spec 13 "Moving bookings, refunds until kickoff and phone numbers",
// section 1: a player without a mobile is asked before their next booking
// or join (ensurePhone), and the server's phone_required opens the same ask
// (noticePhoneRequired). Each way to book or join, here.
const mockEnsure = jest.fn();
const mockNotice = jest.fn();
jest.mock('@/lib/account-phone', () => ({
  ...jest.requireActual('@/lib/account-phone'),
  ensurePhone: (ask?: () => void) => mockEnsure(ask),
  noticePhoneRequired: (message: string | undefined, ask?: () => void) => (ask ? mockNotice(message, ask) : mockNotice(message)),
}));
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));
const mockBookSlot = jest.fn();
jest.mock('@/lib/booking-actions', () => ({ bookSlot: (...a: unknown[]) => mockBookSlot(...a) }));

import { payForSlot, type PaymentSheet } from '@/lib/booking-checkout';
import { acceptOpposition } from '@/lib/booking-opposition';
import { acceptOppositionPost } from '@/lib/booking-posts';
import { acceptInvite, describeInviteError } from '@/lib/invites';
import { bookLaRouleta } from '@/lib/la-rouleta';
import { joinLaRouletaPlayer, joinLaRouletaTeam } from '@/lib/la-rouleta-join';
import { describeSquadError } from '@/lib/squad-errors';
import { joinSquadPost, offerOpposition } from '@/lib/squads';

const ASK = 'Add your mobile so the venue can reach you';
const refused = { data: null, error: { message: 'phone_required' } };
const slot = { venueId: 'v1', day: '2026-12-16', start: '19:00', end: '20:00', format: '5-a-side', playersPerSide: 5 as const };
const card = { method: 'card' as const, acceptNonRefundable: false, useCredit: false };
const sheet: PaymentSheet = { init: jest.fn(), present: jest.fn() };
const rouleta = { venueId: 'v1', day: '2026-12-16', start: '18:00', format: '5-a-side', teamId: 't1', pitchIds: ['p1', 'p2'] };

beforeEach(() => {
  jest.clearAllMocks();
  mockEnsure.mockResolvedValue(true);
  mockNotice.mockReturnValue(false);
});

describe('no mobile yet: asked first, nothing sent', () => {
  beforeEach(() => mockEnsure.mockResolvedValue(false));

  it('booking a pitch', async () => {
    expect(await payForSlot({ slot, mode: 'each_pays_own_spot', pay: card, bookingId: null }, sheet)).toEqual({
      status: 'error',
      message: ASK,
      bookingId: null,
      phoneAsked: true,
    });
    expect(mockBookSlot).not.toHaveBeenCalled();
  });

  // Retest 14 December, item 1: the venue page opens the ask itself.
  it('booking a pitch: the caller’s own ask, when it has one', async () => {
    const askPhone = jest.fn();
    await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: null, askPhone }, sheet);
    expect(mockEnsure).toHaveBeenCalledWith(askPhone);
  });

  it('joining a game or offering a team', async () => {
    const join = await joinSquadPost('post1');
    expect(describeSquadError(join.error!)).toBe(ASK);
    const offer = await offerOpposition('post1', 't1');
    expect(describeSquadError(offer.error!)).toBe(ASK);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('booking or joining La Rouleta', async () => {
    expect(await bookLaRouleta(rouleta)).toEqual({ error: ASK, code: 'phone_required' });
    expect(await joinLaRouletaTeam('b1', 't1')).toEqual({ error: ASK, code: 'phone_required' });
    expect(await joinLaRouletaPlayer('b1', 't1')).toEqual({ error: ASK, code: 'phone_required' });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('accepting to play as the opponent', async () => {
    expect(await acceptOpposition('i1', 'each_pays_responsible')).toEqual({ error: ASK });
    expect(await acceptOppositionPost('post1', 'each_pays_responsible')).toEqual({ error: ASK });
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

describe('the server says phone_required: the ask opens', () => {
  it('booking a pitch', async () => {
    mockBookSlot.mockResolvedValue(refused);
    mockNotice.mockReturnValue(true);
    const outcome = await payForSlot({ slot, mode: 'each_pays_own_spot', pay: card, bookingId: null }, sheet);
    expect(mockNotice).toHaveBeenCalledWith('phone_required');
    expect(outcome).toEqual({ status: 'error', message: ASK, bookingId: null, phoneAsked: true });
  });

  it('booking a pitch: the server’s refusal goes to the caller’s own ask', async () => {
    mockBookSlot.mockResolvedValue(refused);
    mockNotice.mockReturnValue(true);
    const askPhone = jest.fn();
    await payForSlot({ slot, mode: 'pay_all', pay: card, bookingId: null, askPhone }, sheet);
    expect(mockNotice).toHaveBeenCalledWith('phone_required', askPhone);
  });

  it('every join passes the server’s refusal to the ask', async () => {
    mockRpc.mockResolvedValue(refused);
    await joinSquadPost('post1');
    await offerOpposition('post1', 't1');
    await bookLaRouleta(rouleta);
    await joinLaRouletaTeam('b1', 't1');
    await joinLaRouletaPlayer('b1', 't1');
    expect(await acceptOpposition('i1', 'each_pays_responsible')).toEqual({ error: ASK });
    expect(await acceptOppositionPost('post1', 'each_pays_responsible')).toEqual({ error: ASK });
    expect(mockNotice).toHaveBeenCalledTimes(7);
    expect(mockNotice.mock.calls.every(([m]) => m === 'phone_required')).toBe(true);
  });

  it('an invite (game or team): the server decides, its refusal opens the ask', async () => {
    mockRpc.mockResolvedValue(refused);
    const { error } = await acceptInvite('i1');
    expect(mockEnsure).not.toHaveBeenCalled();
    expect(mockNotice).toHaveBeenCalledWith('phone_required');
    expect(describeInviteError(error!)).toBe(ASK);
  });

  it('another refusal is left to the screen', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'post_full' } });
    await joinSquadPost('post1');
    expect(mockNotice).toHaveBeenCalledWith('post_full');
  });
});
