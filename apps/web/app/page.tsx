import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Check, Footprints, Link2, Lock, MapPin } from 'lucide-react';
import styles from './page.module.css';

const steps = [
  { icon: MapPin, title: 'Drop two pins', text: 'One for the building, one for where people should enter.' },
  { icon: Footprints, title: 'Add a landmark', text: 'The pharmacy, the blue kiosk, the gate your rider can actually spot.' },
  { icon: Link2, title: 'Send one link', text: 'Share it on WhatsApp or copy the link. Guests can open it without signing up.' },
];

function Brand() {
  return (
    <Link className={styles.brand} href="/" aria-label="NaHere home">
      <span><MapPin size={22} aria-hidden /></span>
      NaHere<i>.</i>
    </Link>
  );
}

export default function Home() {
  return (
    <div className={styles.site}>
      <header className={styles.header}>
        <div className={styles.wrap}>
          <Brand />
          <nav className={styles.actions} aria-label="Main navigation">
            <a className={styles.howLink} href="#how">How it works</a>
            <Link href="/login">Sign in</Link>
            <Link className={styles.primary} href="/register">Get started <ArrowUpRight size={16} aria-hidden /></Link>
          </nav>
        </div>
      </header>
      <main className={styles.wrap}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.copy}>
            <span className={styles.pill}>Made for finding your way in Nigeria</span>
            <h1 id="hero-title">They’ll find<br />your <em>actual gate.</em></h1>
            <p>Pin your entrance, add the landmarks people know, and send one link. Your rider, your visitor, anyone coming over can see exactly where to go.</p>
            <div className={styles.actions}>
              <Link className={styles.primary} href="/register">Create your address <ArrowRight size={19} aria-hidden /></Link>
              <a className={styles.secondary} href="#example">See an example <ArrowUpRight size={17} aria-hidden /></a>
            </div>
            <small className={styles.privacy}><Lock size={15} aria-hidden /> You choose who can see your address.</small>
          </div>
          <figure className={styles.photo}>
            <Image src="/nahere-rider.webp" alt="A delivery rider checking his phone beside a yellow compound gate" fill sizes="(max-width: 680px) 95vw, (max-width: 1250px) 50vw, 570px" loading="eager" unoptimized />
            <figcaption className={styles.photoTag}>
              <span className={styles.pin}><MapPin size={23} aria-hidden /></span>
              <span><strong>Yellow gate, Yaba</strong><small>Turn left after the pharmacy</small></span>
              <Check size={18} aria-hidden />
            </figcaption>
          </figure>
        </section>
        <section id="how" className={styles.section} aria-labelledby="how-title">
          <p className={styles.eyebrow}>How it works</p>
          <h2 id="how-title">From “I dey where?”<br />to “I don reach.”</h2>
          <div className={styles.cards}>
            {steps.map(({ icon: Icon, title, text }) => (
              <article className={styles.card} key={title}>
                <span className={styles.cardIcon}><Icon size={22} aria-hidden /></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="example" className={styles.example} aria-labelledby="example-title">
          <div>
            <p className={styles.eyebrow}>Sample guest directions</p>
            <h2 id="example-title">Yellow gate, Yaba</h2>
            <p>Akoka, Yaba, Lagos. Turn left after the pharmacy, then look for the yellow gate beside the blue kiosk.</p>
          </div>
          <Link className={styles.primary} href="/register">Create your address <ArrowRight size={18} aria-hidden /></Link>
        </section>
      </main>
      <footer className={styles.footer}>
        <div className={styles.wrap}>
          <Brand />
          <Link href="/find">Find a NaHere address <ArrowUpRight size={16} aria-hidden /></Link>
        </div>
      </footer>
    </div>
  );
}
