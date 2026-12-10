// P1d screens: "Refund a player" in one booking's sheet on the venue
// dashboard (spec 13 "Venue cancellation policy", Panos, 8 and 9 December).
// After the cutoff and until the booking is paid out, staff can give one
// player their part of the pitch back, once per share: the card part to the
// card, the credit part to its credit, ticked cash handed back. The venue
// gets that much less; Futty keeps the service fee; nobody else's share
// changes; the server tells the player. The server says who can get one and
// how much (venue_goodwill_refund_options): nothing shows while it sends [].
// Refund is one call (refund_player_goodwill) with the share id only.
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";

import { Banner, Button, ListRow, SectionHeader, Text } from "@/components/ui";
import { space } from "@/constants/futty-theme";
import { useTranslation } from "@/lib/i18n";
import { formatEuros } from "@/lib/money/format";
import { makeStyles } from "@/lib/theme";
import {
  fetchGoodwillOptions,
  goodwillConfirmWords,
  goodwillSplitWords,
  refundPlayerGoodwill,
  type GoodwillOption,
} from "@/lib/venue-today";

export type GoodwillRefundSectionProps = {
  bookingId: string;
  /** After a refund: the dashboard reads "Cash to hand back" again. */
  onRefunded?: () => void;
};

type Done = { name: string; total: string; split: string };

export function GoodwillRefundSection({
  bookingId,
  onRefunded,
}: GoodwillRefundSectionProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [rows, setRows] = useState<GoodwillOption[]>([]);
  const [open, setOpen] = useState<GoodwillOption | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const running = useRef(false);
  const call = useRef(0);

  const load = useCallback(async () => {
    const id = ++call.current;
    const loaded = await fetchGoodwillOptions(bookingId);
    if (id !== call.current) return;
    // A failed read shows nothing: the rest of the sheet still works.
    setRows("data" in loaded ? loaded.data : []);
  }, [bookingId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function refund(row: GoodwillOption) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    const result = await refundPlayerGoodwill(row.share_id);
    if ("refund" in result) {
      const r = result.refund;
      setDone({
        name: row.player_name,
        total: formatEuros(r.total_cents),
        split: goodwillSplitWords(r).join(" · "),
      });
      setOpen(null);
      onRefunded?.();
    } else {
      setError(result.error);
    }
    await load();
    setBusy(false);
    running.current = false;
  }

  if (rows.length === 0 && !done && !open) return null;

  return (
    <View style={styles.section} testID="goodwill-refund">
      {rows.length > 0 || open ? (
        <SectionHeader title={t("venueToday.goodwill.title")} />
      ) : null}
      {done ? (
        <Banner
          tone="info"
          message={t("venueToday.goodwill.done", {
            name: done.name,
            amount: done.total,
            split: done.split,
          })}
        />
      ) : null}
      {open ? (
        <View style={styles.confirm} testID="goodwill-refund-confirm-panel">
          <Text variant="headline">
            {t("venueToday.goodwill.confirmTitle", { name: open.player_name })}
          </Text>
          <Text tabular>
            {t("venueToday.goodwill.back", {
              amount: formatEuros(open.total_cents),
            })}
          </Text>
          <Text tabular tone="inkMuted">
            {goodwillSplitWords(open).join(" · ")}
          </Text>
          {goodwillConfirmWords(open).map((line) => (
            <Text key={line} tabular>
              {line}
            </Text>
          ))}
          {error ? (
            <Text tone="danger" accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <Button
            testID="goodwill-refund-confirm"
            label={t("venueToday.goodwill.refund")}
            variant="destructive"
            loading={busy}
            onPress={() => void refund(open)}
          />
          <Button
            label={t("venueToday.goodwill.cancel")}
            variant="plain"
            disabled={busy}
            onPress={() => {
              setOpen(null);
              setError(null);
            }}
          />
        </View>
      ) : (
        rows.map((row) => {
          const title = row.cancelled
            ? `${row.player_name} · ${t("venueToday.goodwill.cancelled")}`
            : row.player_name;
          const subtitle = [
            t("venueToday.goodwill.back", {
              amount: formatEuros(row.total_cents),
            }),
            ...goodwillSplitWords(row),
          ].join(" · ");
          return (
            <ListRow
              key={row.share_id}
              variant="pill"
              testID={`goodwill-refund-${row.share_id}`}
              title={title}
              subtitle={subtitle}
              chevron
              accessibilityLabel={`${title}, ${subtitle}`}
              onPress={() => {
                setDone(null);
                setError(null);
                setOpen(row);
              }}
            />
          );
        })
      )}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: space.sm },
  confirm: { gap: space.sm },
}));
