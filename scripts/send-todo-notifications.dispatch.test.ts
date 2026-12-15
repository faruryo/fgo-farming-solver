import { describe, expect, it, vi } from 'vitest'

import {
  SEND_NOTIFICATION_TIMEOUT_MS,
  sendValidatedNotification,
} from './send-todo-notifications'

const VALID_P256DH =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U'
const VALID_AUTH = 'test-push-auth-0000000'

describe('sendValidatedNotification', () => {
  it('skips invalid legacy endpoints without calling sendNotification', async () => {
    const mockSender = vi.fn()
    const payload = JSON.stringify({ title: 'test', body: '', url: '/' })

    const sent = await sendValidatedNotification(
      {
        endpoint: 'https://attacker.example.com/ssrf',
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
      payload,
      mockSender,
    )

    expect(sent).toBe(false)
    expect(mockSender).not.toHaveBeenCalled()
  })

  it('sends valid browser push endpoints with a bounded timeout option', async () => {
    const mockSender = vi
      .fn()
      .mockResolvedValue({ statusCode: 201, body: '', headers: {} })
    const payload = JSON.stringify({ title: 'test', body: '', url: '/' })
    const endpoint = 'https://fcm.googleapis.com/fcm/send/token-123'

    const sent = await sendValidatedNotification(
      {
        endpoint,
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
      payload,
      mockSender,
    )

    expect(sent).toBe(true)
    expect(mockSender).toHaveBeenCalledTimes(1)
    expect(mockSender).toHaveBeenCalledWith(
      { endpoint, keys: { p256dh: VALID_P256DH, auth: VALID_AUTH } },
      payload,
      { timeout: SEND_NOTIFICATION_TIMEOUT_MS },
    )
    expect(SEND_NOTIFICATION_TIMEOUT_MS).toBe(10_000)
  })

  it('passes canonicalized URL href to sender for defense-in-depth', async () => {
    const mockSender = vi
      .fn()
      .mockResolvedValue({ statusCode: 201, body: '', headers: {} })
    const payload = JSON.stringify({ title: 'test', body: '', url: '/' })

    const sent = await sendValidatedNotification(
      {
        endpoint: 'https://FCM.GOOGLEAPIS.COM:443/fcm/send/token-123',
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
      payload,
      mockSender,
    )

    expect(sent).toBe(true)
    expect(mockSender).toHaveBeenCalledTimes(1)
    expect(mockSender).toHaveBeenCalledWith(
      {
        endpoint: 'https://fcm.googleapis.com/fcm/send/token-123',
        keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
      },
      payload,
      { timeout: SEND_NOTIFICATION_TIMEOUT_MS },
    )
  })

  it('skips backslash-@ parser-differential endpoints without calling sendNotification', async () => {
    const mockSender = vi.fn()
    const payload = JSON.stringify({ title: 'test', body: '', url: '/' })

    const sent = await sendValidatedNotification(
      {
        endpoint: 'https://fcm.googleapis.com\\@attacker.example:8443/ssrf',
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
      payload,
      mockSender,
    )

    expect(sent).toBe(false)
    expect(mockSender).not.toHaveBeenCalled()
  })
})
