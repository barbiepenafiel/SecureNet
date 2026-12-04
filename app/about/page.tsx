import type { Metadata } from 'next'
import Link from 'next/link'
import { DEMO_VIDEO_URL, FACTS, FEATURES, MANUAL_URL, ROLES, TEAM, VERSION, videoEmbed } from '@/lib/landing'
import s from './about.module.css'

export const metadata: Metadata = {
  title: 'SmartCampus SecureNet — Campus network monitoring for DNSC',
  description: 'Device discovery, topology mapping, SNMP monitoring, real-time alerts and an audit trail for the Davao del Norte State College campus network.',
}

const SITE = 'https://securenet-khaki.vercel.app'

function Icon({ name, size = 22 }: { name: string; size?: number }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  switch (name) {
    case 'radar': return <svg {...p}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><path d="M12 12l6-6" /><circle cx="12" cy="12" r="1" fill="currentColor" /></svg>
    case 'pulse': return <svg {...p}><path d="M3 12h4l2-6 4 12 2-6h6" /></svg>
    case 'chip': return <svg {...p}><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" /></svg>
    case 'map': return <svg {...p}><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" /><path d="M9 4v14M15 6v14" /></svg>
    case 'bell': return <svg {...p}><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>
    case 'mail': return <svg {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
    case 'chart': return <svg {...p}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
    case 'list': return <svg {...p}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>
    case 'shield': return <svg {...p}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3z" /><path d="m9 12 2 2 4-4" /></svg>
    case 'clock': return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
    case 'users': return <svg {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.3c2 .8 3.5 2.8 3.5 5.7" /></svg>
    case 'laptop': return <svg {...p}><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 19h20" /></svg>
    case 'cloud': return <svg {...p}><path d="M7 18a4.5 4.5 0 0 1-.5-8.97A6 6 0 0 1 18 9.5a4 4 0 0 1-1 8.5H7z" /></svg>
    case 'screen': return <svg {...p}><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></svg>
    case 'router': return <svg {...p}><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 16.5h.01M11 16.5h.01M8 13l-2-5M16 13l2-5M9.5 6.5a4 4 0 0 1 5 0" /></svg>
    case 'check': return <svg {...p} strokeWidth={2.4}><path d="m5 12 5 5 9-10" /></svg>
    case 'arrow': return <svg {...p} strokeWidth={2}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
    case 'play': return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="m10 8 6 4-6 4z" fill="currentColor" /></svg>
    case 'book': return <svg {...p}><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z" /><path d="M4 19a2 2 0 0 1 2-2h13" /></svg>
    default: return null
  }
}

const NAV = [
  ['#about', 'About'], ['#features', 'Features'], ['#how', 'How it works'], ['#roles', 'Roles'],
  ...(DEMO_VIDEO_URL ? [['#demo', 'Demo']] : []),
  ['#get-started', 'Get started'], ['#team', 'Team'],
] as [string, string][]

const initials = (name: string) => name.split(' ').filter(w => /^[A-Z][a-z]/.test(w)).slice(0, 2).map(w => w[0]).join('')

export default function AboutPage() {
  const video = DEMO_VIDEO_URL ? videoEmbed(DEMO_VIDEO_URL) : null
  return (
    <div className={s.page}>
      <a href="#main" className={s.skip}>Skip to content</a>

      {/* ── Header ── */}
      <header className={s.header}>
        <div className={s.headerInner}>
          <a href="#top" className={s.brand} aria-label="SmartCampus SecureNet, back to top">
            <img src="/images/securenet-shield.png" alt="" width={32} height={34} />
            <span><em className={s.sc}>SmartCampus </em><b>SecureNet</b></span>
          </a>
          <nav aria-label="Page sections" className={s.nav}>
            <ul className={s.navList}>{NAV.map(([h, l]) => <li key={h}><a href={h}>{l}</a></li>)}</ul>
            <details className={s.menu}>
              <summary aria-label="Open menu"><span /><span /><span /></summary>
              <ul>{NAV.map(([h, l]) => <li key={h}><a href={h}>{l}</a></li>)}</ul>
            </details>
          </nav>
          <Link href="/login" className={s.btnSmall}>Sign in</Link>
        </div>
      </header>

      <main id="main">
        {/* ── Hero ── */}
        <section id="top" className={s.hero}>
          <div className={s.heroGrid} aria-hidden="true" />
          <div className={s.glowA} aria-hidden="true" />
          <div className={s.glowB} aria-hidden="true" />
          <div className={s.heroInner}>
            <div className={s.heroText}>
              <p className={s.pill}><span className={s.dot} />Network Operations Center · DNSC</p>
              <h1>See every device on the campus network, <span className={s.grad}>in one place.</span></h1>
              <p className={s.lead}>
                SmartCampus SecureNet finds the devices on the campus network, shows how they connect, checks them
                every 15 seconds and tells the IT team the moment something goes wrong.
              </p>
              <div className={s.ctas}>
                <Link href="/login" className={s.btn}>Open SecureNet <Icon name="arrow" size={18} /></Link>
                {DEMO_VIDEO_URL && <a href="#demo" className={s.btnGlass}><Icon name="play" size={18} /> Watch the demo</a>}
                {MANUAL_URL && <a href={MANUAL_URL} className={s.btnGlass} target="_blank" rel="noopener"><Icon name="book" size={18} /> User manual</a>}
              </div>
              <ul className={s.heroChecks}>
                <li><Icon name="check" size={16} /> Web-based, nothing to install</li>
                <li><Icon name="check" size={16} /> Desktop and mobile browsers</li>
              </ul>
            </div>
            <div className={s.heroVisual}>
              <div className={s.window}>
                <div className={s.windowBar} aria-hidden="true"><i /><i /><i /><span>securenet-khaki.vercel.app</span></div>
                <img src="/landing/dashboard.webp" width={1600} height={960} fetchPriority="high"
                  alt="SecureNet dashboard: network health cards, a 24-hour latency chart, recent alerts and device health" />
              </div>
              <div className={`${s.float} ${s.floatA}`} aria-hidden="true"><span className={s.live} />Live · checked every 15 s</div>
              <div className={`${s.float} ${s.floatB}`} aria-hidden="true"><Icon name="bell" size={16} />Real-time alerts</div>
              <div className={`${s.float} ${s.floatC}`} aria-hidden="true"><Icon name="shield" size={16} />ICMP · ARP · SNMP</div>
            </div>
          </div>
        </section>

        {/* ── Facts ── */}
        <section className={s.facts} aria-label="SecureNet at a glance">
          {FACTS.map(f => (
            <div key={f.label} className={s.fact} style={{ '--c': f.tone[0], '--c2': f.tone[1] } as React.CSSProperties}>
              <span className={s.factIcon}><Icon name={f.icon} size={22} /></span>
              <div className={s.factText}><b>{f.value}</b><span>{f.label}</span></div>
            </div>
          ))}
        </section>

        {/* ── About ── */}
        <section id="about" className={s.section}>
          <header className={s.head}>
            <p className={s.eyebrow}>About the system</p>
            <h2>Built for the people who keep the campus connected</h2>
            <p>A web-based device mapping and monitoring dashboard for network and security devices, developed for Davao del Norte State College.</p>
          </header>
          <div className={s.about}>
            <article className={`${s.aboutCard} ${s.problem}`}>
              <span className={s.badgeRed}>The problem</span>
              <p>A campus network has hundreds of routers, switches, access points, servers and computers across many buildings. Without monitoring, the IT team learns about an outage only when users complain, can&apos;t see which device failed or where it is, and has no record of what happened.</p>
            </article>
            <article className={`${s.aboutCard} ${s.solution}`}>
              <span className={s.badgeGreen}>Our objectives</span>
              <ul className={s.checks}>
                <li><Icon name="check" size={16} />Discover devices on the network automatically</li>
                <li><Icon name="check" size={16} />Map how devices connect and where they are</li>
                <li><Icon name="check" size={16} />Monitor status, latency and SNMP health continuously</li>
                <li><Icon name="check" size={16} />Alert the right people at once, in the app and by email</li>
                <li><Icon name="check" size={16} />Keep a secure, complete history of events and actions</li>
              </ul>
            </article>
          </div>
          <div className={s.audience}>
            <div><b>Network Admins</b><span>run and configure the system</span></div>
            <div><b>IT Staff</b><span>watch the network and respond to alerts</span></div>
            <div><b>The DNSC community</b><span>gets faster detection and repair of network problems</span></div>
          </div>
        </section>

        {/* ── Features ── */}
        <section id="features" className={`${s.section} ${s.soft}`}>
          <header className={s.head}>
            <p className={s.eyebrow}>Features</p>
            <h2>Everything the IT team needs, on one screen</h2>
          </header>
          <div className={s.bento}>
            {FEATURES.map(f => (
              <article key={f.title} className={`${s.feature} ${f.wide ? s.wide : ''}`}>
                <span className={s.featureIcon}><Icon name={f.icon} size={24} /></span>
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ── How it works ── */}
        <section id="how" className={`${s.section} ${s.dark}`}>
          <header className={s.head}>
            <p className={s.eyebrow}>How it works</p>
            <h2>From the campus network to your screen</h2>
          </header>
          <ol className={s.flow}>
            {[
              ['router', 'Campus devices', 'Routers, switches, access points, servers and computers. Nothing to install on them.'],
              ['laptop', 'Monitoring agent', 'A computer inside the campus network checks every device with ping, ARP and SNMP.'],
              ['cloud', 'Supabase', 'Stores the results securely and pushes every change live.'],
              ['screen', 'SecureNet dashboard', 'Signed-in staff see it in real time, from any browser.'],
            ].map(([icon, title, text], i) => (
              <li key={title} className={s.flowStep}>
                <span className={s.flowIcon}><Icon name={icon} size={26} /></span>
                <span className={s.flowNo}>Step {i + 1}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ── Roles ── */}
        <section id="roles" className={s.section}>
          <header className={s.head}>
            <p className={s.eyebrow}>User roles</p>
            <h2>The right access for every person</h2>
            <p>Pages a role can&apos;t use are hidden and blocked, and the database checks every request.</p>
          </header>
          <div className={s.roles}>
            {ROLES.map((r, i) => (
              <article key={r.name} className={`${s.role} ${i === 0 ? s.roleMain : ''}`}>
                <span className={s.roleTag}>{r.tag}</span>
                <h3>{r.name}</h3>
                <ul className={s.checks}>{r.can.map(c => <li key={c}><Icon name="check" size={16} />{c}</li>)}</ul>
              </article>
            ))}
          </div>
        </section>

        {/* ── Demo ── */}
        {DEMO_VIDEO_URL && (
          <section id="demo" className={`${s.section} ${s.soft}`}>
            <header className={s.head}>
              <p className={s.eyebrow}>Demo</p>
              <h2>See SecureNet in action</h2>
            </header>
            <div className={s.video}>
              {video?.kind === 'frame' && <iframe src={video.src} title="SecureNet demo video" allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" />}
              {video?.kind === 'file' && <video src={video.src} controls preload="metadata" />}
            </div>
            <p className={s.center}><a href={DEMO_VIDEO_URL} target="_blank" rel="noopener">Open the video in a new tab</a></p>
          </section>
        )}

        {/* ── Get started + requirements ── */}
        <section id="get-started" className={`${s.section} ${DEMO_VIDEO_URL ? '' : s.soft}`}>
          <header className={s.head}>
            <p className={s.eyebrow}>Get started</p>
            <h2>Up and running in four steps</h2>
            <p>SecureNet is a web application, so there is nothing to download or install. Version {VERSION}.</p>
          </header>
          <div className={s.start}>
            <ol className={s.timeline}>
              <li><b>Get an invitation</b><span>A Network Admin adds you in Settings → Roles &amp; Access. There is no public sign-up.</span></li>
              <li><b>Verify your email</b><span>Open the invitation from SecureNet and select <i>Set up your account</i>, then <i>Verify and continue</i>.</span></li>
              <li><b>Choose your password</b><span>At least 8 characters, with letters and numbers.</span></li>
              <li><b>Sign in</b><span>At <a href={SITE}>{SITE.replace('https://', '')}</a>. Forgot it? Use <i>Forgot password?</i> on the sign-in page.</span></li>
            </ol>
            <aside id="requirements" className={s.reqs}>
              <h3>System requirements</h3>
              <dl>
                <dt>To use SecureNet</dt>
                <dd>A current Chrome, Edge, Firefox or Safari on Windows, macOS, Linux, Android or iOS, an internet connection, and an account from a Network Admin.</dd>
                <dt>Monitoring agent computer</dt>
                <dd>Windows 10 or 11 on the campus network, Node.js 22.18 or newer with pm2, and outbound HTTPS to Supabase.</dd>
                <dt>Network devices</dt>
                <dd>Any device that answers ping or ARP. SNMP v2c read-only adds CPU, memory and traffic.</dd>
              </dl>
            </aside>
          </div>
        </section>

        {/* ── Team ── */}
        <section id="team" className={s.section}>
          <header className={s.head}>
            <p className={s.eyebrow}>Development team</p>
            <h2>The people behind SecureNet</h2>
          </header>
          <div className={s.team}>
            {TEAM.map(m => (
              <article key={m.name} className={s.member}>
                <span className={s.avatar} aria-hidden="true">{initials(m.name)}</span>
                <h3>{m.name}</h3>
                <p className={s.memberRole}>{m.role}</p>
                <p>{m.does}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ── Call to action ── */}
        <section className={s.cta}>
          <div className={s.ctaInner}>
            <h2>Ready to see your network?</h2>
            <p>Sign in with the account your Network Admin created for you.</p>
            <div className={s.ctas}>
              <Link href="/login" className={s.btnLight}>Open SecureNet <Icon name="arrow" size={18} /></Link>
              {MANUAL_URL && <a href={MANUAL_URL} className={s.btnGlass} target="_blank" rel="noopener"><Icon name="book" size={18} /> Read the user manual</a>}
            </div>
          </div>
        </section>
      </main>

      {/* ── Footer ── */}
      <footer className={s.footer}>
        <div className={s.footerInner}>
          <div className={s.footerBrand}>
            <div className={s.brand}><img src="/images/securenet-shield.png" alt="" width={28} height={30} /><span>SmartCampus <b>SecureNet</b></span></div>
            <p>Campus network monitoring for Davao del Norte State College.</p>
          </div>
          <div>
            <h4>Explore</h4>
            <ul>{NAV.slice(0, 4).map(([h, l]) => <li key={h}><a href={h}>{l}</a></li>)}</ul>
          </div>
          <div>
            <h4>Resources</h4>
            <ul>
              <li><Link href="/login">Sign in</Link></li>
              <li><Link href="/forgot-password">Reset your password</Link></li>
              {MANUAL_URL && <li><a href={MANUAL_URL} target="_blank" rel="noopener">User manual (PDF)</a></li>}
              <li><a href="https://github.com/barbiepenafiel/SecureNet" target="_blank" rel="noopener">Source code on GitHub</a></li>
            </ul>
          </div>
          <div>
            <h4>Support</h4>
            <p>For an account or help, contact your Network Admin, or the SecureNet team at the Institute of Computing, DNSC.</p>
          </div>
        </div>
        <p className={s.copy}>© {new Date().getFullYear()} SmartCampus SecureNet · Davao del Norte State College. All rights reserved.</p>
      </footer>
    </div>
  )
}
