import Block, { type BlockOwnProps } from '../Block/Block'

interface MessageProps extends BlockOwnProps {
  message: {
    isOwn: boolean
    content: string
    time: string
    name: string
    avatarUrl: string
    initials: string
  }
}

export default class Message extends Block<MessageProps> {
  static componentName = 'Message'

  protected template = `<div class="message {{#if message.isOwn}}message--own{{/if}}">
    {{#unless message.isOwn}}<span class="message__avatar" aria-hidden="true">{{#if message.avatarUrl}}<img src="{{message.avatarUrl}}" alt="" />{{else}}{{message.initials}}{{/if}}</span>{{/unless}}
    <div class="message__content">
      {{#unless message.isOwn}}<span class="message__author">{{message.name}}</span>{{/unless}}
      <div class="message__bubble">
        <p class="message__text">{{message.content}}</p>
        <time class="message__time">{{message.time}}</time>
      </div>
    </div>
  </div>`
}
