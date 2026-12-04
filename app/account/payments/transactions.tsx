// R6: All transactions is now Payments' activity list. This route stays so
// old links keep working: it opens Payments.
import { Redirect } from 'expo-router';

export default function TransactionsScreen() {
  return <Redirect href="/account/payments" />;
}
