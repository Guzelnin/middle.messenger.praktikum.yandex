import { afterEach, describe, expect, it, vi } from 'vitest'
import ChatSocket from './ChatSocket'

class FakeWebSocket extends EventTarget {
  static readonly OPEN = 1
  static latest: FakeWebSocket
  readyState = 0
  sent: string[] = []
  readonly url: string

  constructor(url: string) {
    super()
    this.url = url
    FakeWebSocket.latest = this
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.readyState = 3
    this.dispatchEvent(new Event('close'))
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.dispatchEvent(new Event('open'))
  }

  receive(data: unknown) {
    this.dispatchEvent(
      new MessageEvent('message', { data: JSON.stringify(data) }),
    )
  }
}

describe('WebSocket чата', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('загружает историю, отправляет сообщения и сортирует их по времени', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket)
    const onMessages = vi.fn()
    const socket = new ChatSocket(7, 12, 'token', onMessages, vi.fn())
    const instance = FakeWebSocket.latest

    expect(instance?.url).toBe('wss://ya-praktikum.tech/ws/chats/7/12/token')
    instance?.open()
    expect(instance?.sent[0]).toBe('{"content":"0","type":"get old"}')
    expect(socket.send('привет')).toBe(true)
    expect(instance?.sent[1]).toBe('{"content":"привет","type":"message"}')
    instance?.receive([
      { id: 2, user_id: 8, time: 't2', type: 'message', content: 'второе' },
      { id: 1, user_id: 7, time: 't1', type: 'message', content: 'первое' },
    ])

    expect(onMessages).toHaveBeenCalledWith(
      [
        { id: 1, user_id: 7, time: 't1', type: 'message', content: 'первое' },
        { id: 2, user_id: 8, time: 't2', type: 'message', content: 'второе' },
      ],
      true,
    )
    socket.close()
  })
})
