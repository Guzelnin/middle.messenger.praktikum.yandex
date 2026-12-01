import { describe, expect, it } from 'vitest'
import Message from './Message'

describe('Компонент сообщения', () => {
  it('безопасно выводит текст и скрывает автора у своего сообщения', () => {
    const component = new Message({
      message: {
        content: '<img src=x onerror=alert(1)>',
        time: '10:00',
        isOwn: true,
        name: 'Алиса',
        avatarUrl: '',
        initials: 'AL',
      },
    })
    const element = component.element()

    expect(element?.querySelector('.message__avatar img')).toBeNull()
    expect(element?.querySelector('.message__text')?.textContent).toBe(
      '<img src=x onerror=alert(1)>',
    )
    expect(element?.classList.contains('message--own')).toBe(true)
    expect(element?.querySelector('.message__author')).toBeNull()
    expect(element?.querySelector('.message__avatar')).toBeNull()
  })

  it('показывает аватар и ник автора, если они доступны', () => {
    const component = new Message({
      message: {
        content: 'Привет',
        time: '10:00',
        isOwn: false,
        name: 'Борис',
        avatarUrl: 'https://ya-praktikum.tech/api/v2/resources/avatar.png',
        initials: 'BO',
      },
    })

    expect(
      component
        .element()
        ?.querySelector('.message__avatar img')
        ?.getAttribute('src'),
    ).toBe('https://ya-praktikum.tech/api/v2/resources/avatar.png')
    expect(
      component.element()?.querySelector('.message__author')?.textContent,
    ).toBe('Борис')
  })
})
