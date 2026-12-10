// P1d screens: "Refund a player" in a booking's sheet on the venue dashboard
// (spec 13 "Venue cancellation policy", Panos, 8 and 9 December). After the
// cutoff and until the booking is paid out, staff give one player their part
// of the pitch back. Every amount is the server's (venue_goodwill_refund_options
// and refund_player_goodwill); the app only shows them.
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { GoodwillRefundSection } from "@/components/venue/goodwill-refund-section";
import { i18n } from "@/lib/i18n";
import type { GoodwillOption } from "@/lib/venue-today";

const mockRpc = jest.fn();
jest.mock("@/lib/supabase", () => ({
  supabase: { rpc: (fn: string, args: unknown) => mockRpc(fn, args) },
}));
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
}));
jest.mock("@/components/ui/icon-symbol", () =>
  jest
    .requireActual<typeof import("@/components/ui/test-utils")>(
      "@/components/ui/test-utils",
    )
    .iconSymbolMock(),
);

function option(o: Partial<GoodwillOption>): GoodwillOption {
  return {
    share_id: "s1",
    profile_id: "u1",
    player_name: "Eleni",
    cancelled: false,
    card_back_cents: 0,
    credit_back_cents: 0,
    cash_back_cents: 0,
    total_cents: 0,
    ...o,
  };
}

const CARD = option({
  share_id: "s1",
  player_name: "Nikos",
  card_back_cents: 1150,
  total_cents: 1150,
});
// Spec 13 worked example: €5.00 credit + €1.45 card gives €1.00 to the card
// and €5.00 to the credit.
const CREDIT_CARD = option({
  share_id: "s2",
  player_name: "Eleni",
  card_back_cents: 100,
  credit_back_cents: 500,
  total_cents: 600,
});
const CASH = option({
  share_id: "s3",
  player_name: "Marios",
  cash_back_cents: 595,
  total_cents: 595,
});
const CANCELLED = option({
  share_id: "s4",
  player_name: "Andreas",
  cancelled: true,
  card_back_cents: 1000,
  total_cents: 1000,
});
const ROWS = [CARD, CREDIT_CARD, CASH, CANCELLED];

/** The options read answers `lists` in turn (the last one repeats); the
 *  refund answers `refund`. */
function server({
  lists,
  refund,
}: {
  lists: GoodwillOption[][];
  refund?: () => Promise<unknown>;
}) {
  let read = 0;
  mockRpc.mockImplementation((fn: string) => {
    if (fn === "venue_goodwill_refund_options") {
      const data = lists[Math.min(read, lists.length - 1)];
      read += 1;
      return Promise.resolve({ data, error: null });
    }
    if (fn === "refund_player_goodwill" && refund) return refund();
    return Promise.resolve({ data: null, error: { message: "unexpected" } });
  });
}

const optionReads = () =>
  mockRpc.mock.calls.filter(([fn]) => fn === "venue_goodwill_refund_options")
    .length;
const refundCalls = () =>
  mockRpc.mock.calls.filter(([fn]) => fn === "refund_player_goodwill");

beforeEach(() => mockRpc.mockReset());
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("GoodwillRefundSection", () => {
  it("shows nothing when the server sends [] (before the cutoff, or paid out)", async () => {
    server({ lists: [[]] });
    await render(<GoodwillRefundSection bookingId="b1" />);
    expect(mockRpc).toHaveBeenCalledWith("venue_goodwill_refund_options", {
      p_booking_id: "b1",
    });
    expect(screen.queryByTestId("goodwill-refund")).toBeNull();
    expect(screen.queryByText("Refund a player")).toBeNull();
  });

  it("shows nothing when the read fails: the rest of the sheet still works", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    await render(<GoodwillRefundSection bookingId="b1" />);
    expect(screen.queryByTestId("goodwill-refund")).toBeNull();
  });

  it("lists each player with the total back and the server’s split", async () => {
    server({ lists: [ROWS] });
    await render(<GoodwillRefundSection bookingId="b1" />);
    expect(await screen.findByText("Refund a player")).toBeTruthy();
    // Card only.
    expect(screen.getByText("Nikos")).toBeTruthy();
    expect(screen.getByText("€11.50 back · €11.50 to card")).toBeTruthy();
    // Credit + card.
    expect(screen.getByText("Eleni")).toBeTruthy();
    expect(
      screen.getByText("€6.00 back · €1.00 to card · €5.00 to credit"),
    ).toBeTruthy();
    // Cash.
    expect(screen.getByText("Marios")).toBeTruthy();
    expect(
      screen.getByText("€5.95 back · €5.95 cash to hand back"),
    ).toBeTruthy();
    // A player who cancelled late and got nothing back.
    expect(screen.getByText("Andreas · Cancelled")).toBeTruthy();
  });

  it("tapping a row opens the confirm; Cancel closes it without a call", async () => {
    server({ lists: [ROWS] });
    await render(<GoodwillRefundSection bookingId="b1" />);
    await fireEvent.press(await screen.findByTestId("goodwill-refund-s2"));
    expect(screen.getByText("Refund Eleni")).toBeTruthy();
    expect(screen.getByText("€6.00 back")).toBeTruthy();
    expect(screen.getByText("€1.00 to card · €5.00 to credit")).toBeTruthy();
    // Only the card part comes off the payout; the credit part goes back to credit.
    expect(screen.getByText("Your payout is €1.00 less.")).toBeTruthy();
    expect(screen.getByText("€5.00 goes back to their credit at your venue.")).toBeTruthy();
    expect(screen.getByText("Futty keeps the service fee.")).toBeTruthy();
    await fireEvent.press(screen.getByText("Cancel"));
    expect(screen.queryByText("Refund Eleni")).toBeNull();
    expect(refundCalls()).toHaveLength(0);
  });

  it("a cash player’s confirm says the cash is handed back, not taken off the payout", async () => {
    server({ lists: [ROWS] });
    await render(<GoodwillRefundSection bookingId="b1" />);
    await fireEvent.press(await screen.findByTestId("goodwill-refund-s3"));
    expect(screen.getByText("You hand back €5.95 in cash.")).toBeTruthy();
    expect(screen.queryByText(/Your payout is/)).toBeNull();
  });

  it("Refund calls the server once with the share id, shows its amounts and reloads", async () => {
    const onRefunded = jest.fn();
    server({
      lists: [ROWS, [CARD, CASH, CANCELLED]],
      refund: async () => ({
        data: {
          refund_id: "r1",
          share_id: "s2",
          card_back_cents: 100,
          credit_back_cents: 500,
          cash_back_cents: 0,
          total_cents: 600,
        },
        error: null,
      }),
    });
    await render(
      <GoodwillRefundSection bookingId="b1" onRefunded={onRefunded} />,
    );
    await fireEvent.press(await screen.findByTestId("goodwill-refund-s2"));
    await act(async () => {
      await fireEvent.press(screen.getByTestId("goodwill-refund-confirm"));
    });
    expect(refundCalls()).toEqual([
      ["refund_player_goodwill", { p_share_id: "s2" }],
    ]);
    expect(
      await screen.findByText(
        "Eleni gets €6.00 back: €1.00 to card · €5.00 to credit",
      ),
    ).toBeTruthy();
    expect(optionReads()).toBe(2);
    expect(screen.queryByTestId("goodwill-refund-s2")).toBeNull();
    expect(onRefunded).toHaveBeenCalledTimes(1);
  });

  it("a second tap while the refund runs makes no second call", async () => {
    let finish: (v: unknown) => void = () => {};
    server({
      lists: [ROWS],
      refund: () => new Promise((resolve) => (finish = resolve)),
    });
    await render(<GoodwillRefundSection bookingId="b1" />);
    await fireEvent.press(await screen.findByTestId("goodwill-refund-s1"));
    const refund = screen.getByTestId("goodwill-refund-confirm");
    await fireEvent.press(refund);
    await fireEvent.press(refund);
    await fireEvent.press(screen.getByTestId("goodwill-refund-confirm"));
    expect(refundCalls()).toHaveLength(1);
    await act(async () => {
      finish({
        data: {
          refund_id: "r1",
          share_id: "s1",
          card_back_cents: 1150,
          credit_back_cents: 0,
          cash_back_cents: 0,
          total_cents: 1150,
        },
        error: null,
      });
    });
    expect(refundCalls()).toHaveLength(1);
  });

  it.each([
    [
      "before_cutoff",
      "Before the refund cutoff, players cancel in the app themselves.",
    ],
    ["paid_out", "Already paid out, so this booking can't be refunded."],
    ["already_refunded", "This player has already been refunded."],
    ["nothing_to_refund", "There’s nothing to refund for this player."],
    ["not_refundable", "This player’s spot can’t be refunded."],
    ["old_policy", "Old-policy booking, so it can't be refunded here."],
    [
      "goodwill_not_available",
      "Refunds aren’t available for this kind of booking yet.",
    ],
    ["not_venue_staff", "Only the venue's staff can refund a player."],
    ["something_new", "Something went wrong. Try again."],
  ])(
    "a refusal (%s) shows its sentence and nothing is refunded",
    async (code, words) => {
      const onRefunded = jest.fn();
      server({
        lists: [ROWS],
        refund: async () => ({ data: null, error: { message: code } }),
      });
      await render(
        <GoodwillRefundSection bookingId="b1" onRefunded={onRefunded} />,
      );
      await fireEvent.press(await screen.findByTestId("goodwill-refund-s1"));
      await act(async () => {
        await fireEvent.press(screen.getByTestId("goodwill-refund-confirm"));
      });
      const alert = await screen.findByRole("alert");
      expect(alert.props.children).toBe(words);
      expect(onRefunded).not.toHaveBeenCalled();
      // The list is read again: paid out or already refunded drops the row.
      expect(optionReads()).toBe(2);
    },
  );

  describe("Greek, light and dark, 100% and 200%", () => {
    it.each([
      [1, "light"],
      [2, "dark"],
      [1, "dark"],
      [2, "light"],
    ] as const)(
      "text %sx in %s: every line is whole",
      async (textScale, appearance) => {
        await i18n.changeLanguage("el");
        const { TestThemeProvider } = jest.requireActual<
          typeof import("@/lib/theme/theme-provider")
        >("@/lib/theme/theme-provider");
        server({ lists: [ROWS] });
        await render(
          <TestThemeProvider settings={{ textScale, appearance }}>
            <GoodwillRefundSection bookingId="b1" />
          </TestThemeProvider>,
        );
        expect(
          await screen.findByText("Επιστροφή χρημάτων σε άτομο"),
        ).toBeTruthy();
        expect(screen.getByText("Andreas · Έχει ακυρώσει")).toBeTruthy();
        const row = screen.getByText(
          "Επιστροφή 6,00 € · 1,00 € στην κάρτα · 5,00 € στην πίστωση",
        );
        expect(row.props.numberOfLines).toBeUndefined();
        await fireEvent.press(screen.getByTestId("goodwill-refund-s3"));
        for (const line of [
          "Επιστροφή χρημάτων: Marios",
          "Επιστροφή 5,95 €",
          "Επιστρέφεις 5,95 € σε μετρητά.",
          "Το Futty κρατά τη χρέωση υπηρεσίας.",
        ]) {
          expect(screen.getByText(line).props.numberOfLines).toBeUndefined();
        }
        expect(screen.getByText("Άκυρο")).toBeTruthy();
      },
    );
  });
});
