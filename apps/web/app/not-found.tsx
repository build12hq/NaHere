import Link from 'next/link';
import { MapPin } from 'lucide-react';
import styles from '@/components/reference.module.css';

export default function NotFound() {
  return <main className={styles.shell}>
    <section className={styles.content}>
      <div className={styles.card}>
        <span className={styles.iconTile}><MapPin size={22}/></span>
        <h1>We couldn’t find that page.</h1>
        <p>Check the link or ask the sender to share it again.</p>
        <div className={styles.actions}><Link className={styles.cta} href="/">Back to NaHere</Link></div>
      </div>
    </section>
  </main>;
}
