import { PAYMENT_SIMULATION } from '@/lib/api';
import { serverT } from '@/i18n/server';
import styles from './DemoBanner.module.css';

/**
 * Shown on every page of a build with simulated payments (staging, development), so nobody
 * mistakes the demo for the real service. Never in a production build: the flag is off there.
 */
export function DemoBanner({
  locale,
  simulation = PAYMENT_SIMULATION,
}: {
  locale: string;
  simulation?: boolean;
}) {
  if (!simulation) return null;
  const t = serverT(locale);
  return (
    <div role="note" className={styles.banner}>
      {t('demo.banner')}
    </div>
  );
}
