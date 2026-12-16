export type ServiceId = 'physics' | 'vault' | 'ai' | 'twin' | 'policy'

export interface ServiceConfig {
  id: ServiceId
  label: string
  short: string
  port: number
  url: string
}

const env = import.meta.env

export const SERVICES: ServiceConfig[] = [
  {
    id: 'physics',
    label: 'Physics',
    short: 'PHY',
    port: 8000,
    url: env.VITE_PHYSICS_URL ?? 'http://127.0.0.1:8000',
  },
  {
    id: 'vault',
    label: 'Vault',
    short: 'VLT',
    port: 8001,
    url: env.VITE_VAULT_URL ?? 'http://127.0.0.1:8001',
  },
  {
    id: 'ai',
    label: 'AI',
    short: 'AI',
    port: 8002,
    url: env.VITE_AI_URL ?? 'http://127.0.0.1:8002',
  },
  {
    id: 'twin',
    label: 'Twin',
    short: 'TWN',
    port: 8003,
    url: env.VITE_TWIN_URL ?? 'http://127.0.0.1:8003',
  },
  {
    id: 'policy',
    label: 'Policy',
    short: 'PLC',
    port: 8004,
    url: env.VITE_POLICY_URL ?? 'http://127.0.0.1:8004',
  },
]

export const SERVICE_BY_ID: Record<ServiceId, ServiceConfig> = {
  physics: SERVICES[0],
  vault: SERVICES[1],
  ai: SERVICES[2],
  twin: SERVICES[3],
  policy: SERVICES[4],
}
