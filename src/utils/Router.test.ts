import { afterEach, describe, expect, it, vi } from 'vitest'
import Router from './Router'

describe('Роутер', () => {
  const routers: Router[] = []

  const createRouter = () => {
    const router = new Router()
    routers.push(router)
    return router
  }

  afterEach(() => {
    routers.splice(0).forEach((router) => router.stop())
    history.replaceState({}, '', '/')
  })

  it('вызывает обработчик текущего маршрута', () => {
    const render = vi.fn()
    const router = createRouter()
    router.use('/messenger', render)
    router.setAuthenticated(true)
    history.replaceState({}, '', '/messenger')

    router.start()

    expect(render).toHaveBeenCalledOnce()
  })

  it('переходит на зарегистрированный маршрут', () => {
    const render = vi.fn()
    const router = createRouter()
    router.use('/messenger', render)
    router.setAuthenticated(true)
    history.replaceState({}, '', '/')

    router.go('/messenger')

    expect(location.pathname).toBe('/messenger')
    expect(render).toHaveBeenCalledOnce()
  })

  it('открывает страницу 404 для неизвестного адреса', () => {
    const notFound = vi.fn()
    const router = createRouter()
    router.use('/404', notFound)
    history.replaceState({}, '', '/')

    router.go('/unknown')

    expect(notFound).toHaveBeenCalledOnce()
  })

  it('перенаправляет авторизованного пользователя с публичного маршрута', () => {
    const chats = vi.fn()
    const router = createRouter()
    router.use('/messenger', chats)
    router.setAuthenticated(true)
    history.replaceState({}, '', '/')

    router.start()

    expect(location.pathname).toBe('/messenger')
    expect(chats).toHaveBeenCalledOnce()
  })
})
