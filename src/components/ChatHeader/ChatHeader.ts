import Block, { type BlockOwnProps } from '../Block/Block'

interface ChatHeaderProps extends BlockOwnProps {
  title: string
  avatarInitials: string
  avatarUrl: string
  id: number
}

export default class ChatHeader extends Block<ChatHeaderProps> {
  static componentName = 'ChatHeader'

  protected template = `
    <header class="chat__header">
    <div class="chat__user">
      <button class="chat__avatar" type="button" aria-label="Изменить картинку чата" data-action="open-chat-avatar-modal" data-chat-id="{{id}}">{{#if avatarUrl}}<img src="{{avatarUrl}}" alt="" />{{else}}{{avatarInitials}}{{/if}}</button>
      <div class="chat__user-info">
        <h2 class="chat__name">{{title}}</h2>
        <span class="chat__connection-status" data-chat-status aria-live="polite"></span>
      </div>
    </div>
    <div class="chat__menu-wrap">
      <button class="chat__menu-button" type="button" aria-label="Открыть меню" data-action="toggle-chat-menu" aria-expanded="false">⋮</button>
      <div class="chat__menu" data-chat-menu hidden>
        <button type="button" data-action="open-add-user" data-chat-id="{{id}}">Добавить пользователя</button>
        <button type="button" data-action="open-remove-user" data-chat-id="{{id}}">Удалить пользователя</button>
        <button type="button" data-action="open-delete-chat" data-chat-id="{{id}}">Удалить чат</button>
      </div>
    </div>
  </header>
  `
}
