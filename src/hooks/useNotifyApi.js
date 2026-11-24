import { useMemo } from 'react'
import { useConfig } from '../context/ConfigContext'

/** Alerts & notification channel API (server-side, independent of the selected connection). */
export function useNotifyApi() {
  const { api } = useConfig()
  return useMemo(() => {
    const post = (path, body) => api(path, { method: 'POST', body })
    const del = (path) => api(path, { method: 'DELETE' })
    const id = (v) => encodeURIComponent(v)
    return {
      createChannel: (body) => post('/api/notify/channels', body),
      updateChannel: (channelId, body) => post(`/api/notify/channels/${id(channelId)}`, body),
      deleteChannel: (channelId) => del(`/api/notify/channels/${id(channelId)}`),
      /** @param {{ id?, type?, name?, config? }} body — a saved channel (id) or an unsaved draft */
      testChannel: (body) => post('/api/notify/channels/test', body),
      createRule: (body) => post('/api/notify/rules', body),
      updateRule: (ruleId, body) => post(`/api/notify/rules/${id(ruleId)}`, body),
      deleteRule: (ruleId) => del(`/api/notify/rules/${id(ruleId)}`),
    }
  }, [api])
}
