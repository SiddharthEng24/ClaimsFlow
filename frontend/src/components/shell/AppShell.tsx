import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../../auth/useAuth'
import styles from './AppShell.module.css'

export interface NavItem {
  to: string
  label: string
  /** Match only this exact path (so a parent link isn't active on child routes). */
  end?: boolean
}

interface Props {
  /** light = member (surface sidebar), dark = adjuster (--nav-dark sidebar). */
  variant: 'light' | 'dark'
  /** Shown under the brand, e.g. "Member" or "Adjuster". */
  areaLabel: string
  nav: NavItem[]
}

/**
 * Sidebar + content layout. The sidebar color is how users tell the two
 * roles apart. At narrow widths the sidebar stacks above the content.
 */
export function AppShell({ variant, areaLabel, nav }: Props) {
  const { user, logout } = useAuth()
  const name = user?.fullname ?? user?.username ?? ''

  return (
    <div className={`${styles.shell} ${variant === 'dark' ? styles.dark : styles.light}`}>
      <aside className={styles.sidebar}>
        <div className={styles.brandRow}>
          <span className={styles.brand}>Claimsflow</span>
          <span className={styles.area}>{areaLabel}</span>
        </div>

        <nav className={styles.nav} aria-label={`${areaLabel} navigation`}>
          <ul>
            {nav.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    isActive ? `${styles.navLink} ${styles.active}` : styles.navLink
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className={styles.account}>
          <div className={styles.who}>
            <span className={styles.name}>{name}</span>
            {user?.email && <span className={styles.email}>{user.email}</span>}
          </div>
          <button type="button" className={styles.logout} onClick={logout}>
            Log out
          </button>
        </div>
      </aside>

      <main className={styles.content}>
        <Outlet />
      </main>
    </div>
  )
}
