import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { probeHealth } from './lib/api'
import { SERVICES, SERVICE_BY_ID, type ServiceId } from './lib/services'
import type { Workspace } from './types'

const PhysicsWorkspace = lazy(() =>
  import('./components/workspaces/PhysicsWorkspace').then((module) => ({
    default: module.PhysicsWorkspace,
  })),
)
const SoundVault = lazy(() =>
  import('./components/workspaces/SoundVault').then((module) => ({
    default: module.SoundVault,
  })),
)
const AiWorkbench = lazy(() =>
  import('./components/workspaces/AiWorkbench').then((module) => ({
    default: module.AiWorkbench,
  })),
)
const OceanTwin = lazy(() =>
  import('./components/workspaces/OceanTwin').then((module) => ({
    default: module.OceanTwin,
  })),
)
const PolicyRouting = lazy(() =>
  import('./components/workspaces/PolicyRouting').then((module) => ({
    default: module.PolicyRouting,
  })),
)

const tabs: { id: Workspace; label: string }[] = [
  { id: 'physics', label: 'Physics' },
  { id: 'vault', label: 'Sound Vault' },
  { id: 'ai', label: 'AI Workbench' },
  { id: 'twin', label: 'Ocean Twin' },
  { id: 'policy', label: 'Policy & Routing' },
]

type HealthMap = Record<ServiceId, boolean | null>

const INITIAL_HEALTH: HealthMap = {
  physics: null,
  vault: null,
  ai: null,
  twin: null,
  policy: null,
}

function App() {
  const [active, setActive] = useState<Workspace>('physics')
  const [visited, setVisited] = useState<Record<Workspace, boolean>>({
    physics: true,
    vault: false,
    ai: false,
    twin: false,
    policy: false,
  })
  const [health, setHealth] = useState<HealthMap>(INITIAL_HEALTH)

  const selectTab = useCallback((id: Workspace) => {
    setActive(id)
    setVisited((prev) => (prev[id] ? prev : { ...prev, [id]: true }))
  }, [])

  const probeOne = useCallback(async (id: ServiceId) => {
    const online = await probeHealth(SERVICE_BY_ID[id].url)
    setHealth((current) => ({ ...current, [id]: online }))
  }, [])

  useEffect(() => {
    let mounted = true
    const checkAll = async () => {
      const results = await Promise.all(
        SERVICES.map(async (service) => ({
          id: service.id,
          online: await probeHealth(service.url),
        })),
      )
      if (!mounted) return
      setHealth(() => {
        const next: HealthMap = { ...INITIAL_HEALTH }
        for (const result of results) next[result.id] = result.online
        return next
      })
    }
    void checkAll()
    const interval = window.setInterval(() => void checkAll(), 10_000)
    return () => {
      mounted = false
      window.clearInterval(interval)
    }
  }, [])

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="wordmark">
          MARIPHONY <span>STUDIO</span>
        </div>

        <nav className="tabbar" aria-label="Workspaces" role="tablist">
          {tabs.map(({ id, label }, index) => (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active === id}
              aria-controls={`panel-${id}`}
              tabIndex={active === id ? 0 : -1}
              className="tab"
              onClick={() => selectTab(id)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                  event.preventDefault()
                  const delta = event.key === 'ArrowRight' ? 1 : -1
                  const next = tabs[(index + delta + tabs.length) % tabs.length]
                  if (next) {
                    selectTab(next.id)
                    document.getElementById(`tab-${next.id}`)?.focus()
                  }
                }
              }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="service-cluster" aria-label="Service health">
          {SERVICES.map((service) => (
            <span
              key={service.id}
              className={`svc ${health[service.id] ? 'svc-online' : ''}`}
              title={`${service.label} · ${service.url} · port ${service.port} · ${
                health[service.id] === null
                  ? 'checking'
                  : health[service.id]
                    ? 'live'
                    : 'offline'
              }`}
            >
              <i className="svc-dot" aria-hidden="true" />
              <span className="svc-label">{service.short}</span>
            </span>
          ))}
        </div>
      </header>

      <main className="app-body">
        {(() => {
          const fallback = (
            <div className="state" role="status">
              <span className="spinner" />
              <span>Loading workspace</span>
            </div>
          )
          return (
            <>
              {visited.physics && (
                <div
                  id="panel-physics"
                  role="tabpanel"
                  aria-labelledby="tab-physics"
                  aria-hidden={active !== 'physics'}
                  inert={active !== 'physics'}
                  className={`tabpanel ${active !== 'physics' ? 'tabpanel-inactive' : ''}`}
                >
                  <Suspense fallback={fallback}>
                    <PhysicsWorkspace online={health.physics} onProbe={() => void probeOne('physics')} />
                  </Suspense>
                </div>
              )}
              {visited.vault && (
                <div
                  id="panel-vault"
                  role="tabpanel"
                  aria-labelledby="tab-vault"
                  aria-hidden={active !== 'vault'}
                  inert={active !== 'vault'}
                  className={`tabpanel ${active !== 'vault' ? 'tabpanel-inactive' : ''}`}
                >
                  <Suspense fallback={fallback}>
                    <SoundVault online={health.vault} onProbe={() => void probeOne('vault')} />
                  </Suspense>
                </div>
              )}
              {visited.ai && (
                <div
                  id="panel-ai"
                  role="tabpanel"
                  aria-labelledby="tab-ai"
                  aria-hidden={active !== 'ai'}
                  inert={active !== 'ai'}
                  className={`tabpanel ${active !== 'ai' ? 'tabpanel-inactive' : ''}`}
                >
                  <Suspense fallback={fallback}>
                    <AiWorkbench online={health.ai} onProbe={() => void probeOne('ai')} />
                  </Suspense>
                </div>
              )}
              {visited.twin && (
                <div
                  id="panel-twin"
                  role="tabpanel"
                  aria-labelledby="tab-twin"
                  aria-hidden={active !== 'twin'}
                  inert={active !== 'twin'}
                  className={`tabpanel ${active !== 'twin' ? 'tabpanel-inactive' : ''}`}
                >
                  <Suspense fallback={fallback}>
                    <OceanTwin online={health.twin} onProbe={() => void probeOne('twin')} />
                  </Suspense>
                </div>
              )}
              {visited.policy && (
                <div
                  id="panel-policy"
                  role="tabpanel"
                  aria-labelledby="tab-policy"
                  aria-hidden={active !== 'policy'}
                  inert={active !== 'policy'}
                  className={`tabpanel ${active !== 'policy' ? 'tabpanel-inactive' : ''}`}
                >
                  <Suspense fallback={fallback}>
                    <PolicyRouting online={health.policy} onProbe={() => void probeOne('policy')} />
                  </Suspense>
                </div>
              )}
            </>
          )
        })()}
      </main>
    </div>
  )
}

export default App
