import { afterEach, describe, expect, it, vi } from 'vitest'
import HTTPTransport, { APIError } from './HTTPTransport'

class MockXHR {
  static latest: MockXHR
  status = 200
  responseText = ''
  timeout = 0
  withCredentials = false
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: Document | XMLHttpRequestBodyInit | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null

  constructor() {
    MockXHR.latest = this
  }

  open(method: string, url: string) {
    this.method = method
    this.url = url
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }

  send(body?: Document | XMLHttpRequestBodyInit | null) {
    this.body = body ?? null
  }

  respond(status: number, body: unknown) {
    this.status = status
    this.responseText = typeof body === 'string' ? body : JSON.stringify(body)
    this.onload?.()
  }
}

describe('API', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('отправляет запрос, получает ответ', async () => {
    vi.stubGlobal('XMLHttpRequest', MockXHR)
    const transport = new HTTPTransport('/api')
    const response = transport.get<{ ok: boolean }>('/items', {
      page: 2,
      search: 'a b',
      skip: undefined,
    })

    MockXHR.latest.respond(200, { ok: true })

    await expect(response).resolves.toEqual({ ok: true })
    expect(MockXHR.latest.method).toBe('GET')
    expect(MockXHR.latest.url).toBe('/api/items?page=2&search=a+b')
    expect(MockXHR.latest.withCredentials).toBe(true)
  })

  it('отправляет JSON в теле запроса', async () => {
    vi.stubGlobal('XMLHttpRequest', MockXHR)
    const transport = new HTTPTransport('/api')
    const response = transport.post('/items', { title: 'Чат' })

    expect(MockXHR.latest.headers['Content-Type']).toBe('application/json')
    expect(MockXHR.latest.body).toBe('{"title":"Чат"}')
    MockXHR.latest.respond(201, { id: 1 })
    await expect(response).resolves.toEqual({ id: 1 })
  })

  it('передаёт FormData без изменения и возвращает HTTP-ошибку', async () => {
    vi.stubGlobal('XMLHttpRequest', MockXHR)
    const transport = new HTTPTransport('/api')
    const formData = new FormData()
    formData.append('avatar', 'image')
    const response = transport.put('/avatar', formData)

    expect(MockXHR.latest.body).toBe(formData)
    expect(MockXHR.latest.headers['Content-Type']).toBeUndefined()
    MockXHR.latest.respond(400, { reason: 'Некорректный запрос' })
    await expect(response).rejects.toBeInstanceOf(APIError)
    await expect(response).rejects.toMatchObject({
      status: 400,
      message: 'Некорректный запрос',
    })
  })

  it('возвращает понятную ошибку при сбое сети', async () => {
    vi.stubGlobal('XMLHttpRequest', MockXHR)
    const transport = new HTTPTransport('/api')
    const response = transport.get('/items')

    MockXHR.latest.status = 0
    MockXHR.latest.onerror?.()

    await expect(response).rejects.toMatchObject({
      status: 0,
      message: 'Не удалось связаться с сервером',
    })
  })
})
