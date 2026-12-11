// The letters inside a games club badge (phone test, 11 December). A club's
// short name can come from Wikidata in another script only ("Ρεάλ
// Μαδρίτης"); ClubBadge's letters are Latin, so that left an empty circle.
// Then the badge takes the initials of the club's full name, as clubs
// without a short name do.
import { clubCode } from '@/components/ui/club-badge';

export function clubBadgeCode(shortName: string | null | undefined, name: string | null | undefined): string {
  return clubCode(null, shortName) || clubCode(null, name);
}
