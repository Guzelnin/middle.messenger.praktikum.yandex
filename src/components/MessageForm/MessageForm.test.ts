import { describe, expect, it } from 'vitest'
import MessageForm from './MessageForm'

describe('Форма отправки сообщения', () => {
  it('задаёт полю сообщения имя, необходимое для отправки', () => {
    const component = new MessageForm({})
    const element = component.element()

    expect(element?.querySelector('textarea')?.getAttribute('name')).toBe(
      'message',
    )
  })
})
