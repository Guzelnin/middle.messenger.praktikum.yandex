export interface ChatMessageData {
  id: number
  chat_id: number
  user_id: number
  time: string
  type: string
  content: string
}

type SocketStatus = 'connecting' | 'connected' | 'disconnected' | 'error'
type MessageHandler = (messages: ChatMessageData[], replace: boolean) => void

export default class ChatSocket {
  private socket: WebSocket | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private closed = false
  private retries = 0
  private readonly userId: number
  private readonly chatId: number
  private readonly token: string
  private readonly onMessages: MessageHandler
  private readonly onStatus: (status: SocketStatus) => void

  constructor(
    userId: number,
    chatId: number,
    token: string,
    onMessages: MessageHandler,
    onStatus: (status: SocketStatus) => void,
  ) {
    this.userId = userId
    this.chatId = chatId
    this.token = token
    this.onMessages = onMessages
    this.onStatus = onStatus
    this.connect()
  }

  send(content: string): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false
    this.socket.send(JSON.stringify({ content, type: 'message' }))
    return true
  }

  close() {
    this.closed = true
    this.clearTimers()
    this.socket?.close()
    this.socket = null
  }

  private connect() {
    if (this.closed) return
    this.onStatus('connecting')
    const socket = new WebSocket(
      `wss://ya-praktikum.tech/ws/chats/${this.userId}/${this.chatId}/${this.token}`,
    )
    this.socket = socket
    socket.addEventListener('open', () => {
      this.retries = 0
      this.onStatus('connected')
      socket.send(JSON.stringify({ content: '0', type: 'get old' }))
      this.pingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN)
          socket.send(JSON.stringify({ type: 'ping' }))
      }, 30000)
    })
    socket.addEventListener('message', (event: MessageEvent<string>) => {
      try {
        const payload: unknown = JSON.parse(event.data)
        if (
          typeof payload === 'object' &&
          payload !== null &&
          'type' in payload &&
          payload.type === 'error'
        ) {
          this.onStatus('error')
        } else if (Array.isArray(payload)) {
          const messages = payload.filter(this.isChatMessage).reverse()
          this.onMessages(messages, true)
        } else if (this.isChatMessage(payload)) {
          if (payload.type !== 'pong') this.onMessages([payload], false)
        }
      } catch {
        this.onStatus('error')
      }
    })
    socket.addEventListener('error', () => this.onStatus('error'))
    socket.addEventListener('close', () => {
      this.clearPing()
      if (this.socket === socket) this.socket = null
      if (this.closed) return
      this.onStatus('disconnected')
      if (this.retries < 5) {
        const delay = Math.min(1000 * 2 ** this.retries, 15000)
        this.retries += 1
        this.reconnectTimer = setTimeout(() => this.connect(), delay)
      }
    })
  }

  private clearPing() {
    if (this.pingTimer !== null) clearInterval(this.pingTimer)
    this.pingTimer = null
  }

  private clearTimers() {
    this.clearPing()
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
  }

  private isChatMessage(value: unknown): value is ChatMessageData {
    return (
      typeof value === 'object' &&
      value !== null &&
      'content' in value &&
      typeof value.content === 'string' &&
      'user_id' in value &&
      typeof value.user_id === 'number' &&
      'time' in value &&
      typeof value.time === 'string' &&
      'id' in value &&
      typeof value.id === 'number' &&
      'type' in value &&
      typeof value.type === 'string' &&
      value.type === 'message'
    )
  }
}
