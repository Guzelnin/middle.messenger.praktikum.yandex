import {
  SIGN_IN_PAGE_PATH,
  SIGN_UP_PAGE_PATH,
  CHATS_PAGE_PATH,
  PROFILE_PAGE_PATH,
  EDIT_PROFILE_PAGE_PATH,
  EDIT_PASSWORD_PAGE_PATH,
  SERVER_ERROR_PAGE_PATH,
  signInFormFields,
  signUnFormFields,
  editProfileFormFields,
  editPasswordFormFields,
} from '../constants'
import AppView from '../views/AppView'
import { validateField, type FormField } from '../utils/form-validation'
import { APIError } from '../api/HTTPTransport'
import ChatSocket, { type ChatMessageData } from '../api/ChatSocket'
import {
  AuthAPI,
  ChatAPI,
  UserAPI,
  UserSearchAPI,
  type Chat,
  type User,
} from '../api/API'
import Router from '../utils/Router'

export default class AppController {
  private readonly view: AppView
  private readonly appElement: HTMLElement
  private selectedChatId: number | null =
    Number(sessionStorage.getItem('selectedChatId')) || null
  private avatarFile: File | null = null
  private chatAvatarFile: File | null = null
  private chatSocket: ChatSocket | null = null
  private socketChatId: number | null = null
  private socketRequest = 0
  private currentUserId: number | null = null
  private chatMessages: ChatMessageData[] = []
  private chatParticipants: User[] = []
  private chatStatusTimer: ReturnType<typeof setTimeout> | null = null

  private readonly formSelector = [
    'form#my-form',
    'form.profile-page__form',
    'form.message-form',
    'form.chat-search',
    'form[data-form="add-user"]',
    'form[data-form="create-chat"]',
    'form[data-form="remove-user"]',
    'form[data-form="delete-chat"]',
  ].join(', ')

  private handleFieldBlur = (event: FocusEvent) => {
    const field = event.target
    if (!(
      field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement ||
      field instanceof HTMLSelectElement
    ))
      return
    const form = field.form
    if (form?.classList.contains('message-form')) return
    if (form?.matches(this.formSelector)) {
      validateField(field, form, form.dataset.authMode === 'sign-in')
    }
  }

  private handleFieldInput = (event: Event) => {
    const field = event.target
    if (field instanceof HTMLTextAreaElement && field.name === 'message') {
      const submit = field.form?.querySelector<HTMLButtonElement>(
        '.message-form__send',
      )
      if (submit) submit.disabled = field.value.trim().length === 0
      return
    }
    if (field instanceof HTMLInputElement && field.name === 'search') {
      const query = field.value.trim().toLocaleLowerCase()
      const chats =
        this.appElement.querySelectorAll<HTMLElement>('.chat-preview')
      let visibleChats = 0
      chats.forEach((chat) => {
        const title =
          chat
            .querySelector('.chat-preview__name')
            ?.textContent?.toLocaleLowerCase() ?? ''
        const matches = title.includes(query)
        chat.hidden = !matches
        if (matches) visibleChats += 1
      })
      const emptyState = this.appElement.querySelector<HTMLElement>(
        '[data-search-empty]',
      )
      if (emptyState) emptyState.hidden = visibleChats > 0 || query.length === 0
      return
    }
    if (
      !(field instanceof HTMLInputElement) ||
      !['first_name', 'second_name'].includes(field.name) ||
      (event instanceof InputEvent && event.isComposing)
    )
      return
    const firstCharacter = Array.from(field.value)[0]
    if (!firstCharacter) return
    const capitalizedCharacter = firstCharacter.toLocaleUpperCase()
    if (firstCharacter === capitalizedCharacter) return
    const selectionStart = field.selectionStart ?? field.value.length
    const selectionEnd = field.selectionEnd ?? field.value.length
    field.value =
      capitalizedCharacter + field.value.slice(firstCharacter.length)
    const cursorOffset = capitalizedCharacter.length - firstCharacter.length
    field.setSelectionRange(
      selectionStart + cursorOffset,
      selectionEnd + cursorOffset,
    )
  }

  private handleFormSubmit = async (event: SubmitEvent) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement) || !form.matches(this.formSelector))
      return
    event.preventDefault()
    if (form.classList.contains('message-form')) {
      const textarea = form.querySelector<HTMLTextAreaElement>(
        'textarea[name="message"]',
      )
      const content = textarea?.value.trim()
      if (!textarea || !content) return
      const error = form.querySelector<HTMLElement>('[data-message-error]')
      if (!this.chatSocket?.send(content)) {
        if (error) {
          error.textContent = 'Нет соединения с чатом. Попробуйте позже.'
          error.hidden = false
        }
        return
      }
      textarea.value = ''
      const submit = form.querySelector<HTMLButtonElement>(
        '.message-form__send',
      )
      if (submit) submit.disabled = true
      if (error) {
        error.textContent = ''
        error.hidden = true
      }
      return
    }
    const fields = Array.from(
      form.querySelectorAll<FormField>(
        'input[name], textarea[name], select[name]',
      ),
    )
    const requiredOnly = form.dataset.authMode === 'sign-in'
    const valid = fields
      .map((field) => validateField(field, form, requiredOnly))
      .every(Boolean)
    if (!valid) {
      fields
        .find((field) => field.getAttribute('aria-invalid') === 'true')
        ?.focus()
      return
    }
    const values = Object.fromEntries(new FormData(form).entries()) as Record<
      string,
      string
    >
    try {
      if (form.dataset.form === 'add-user') {
        await this.addUser(values.login.trim())
      } else if (form.dataset.form === 'create-chat') {
        const created = await ChatAPI.create(values.title.trim())
        this.selectedChatId = created.id
        sessionStorage.setItem('selectedChatId', String(created.id))
        this.closeChatModal('create-chat')
        await this.render(CHATS_PAGE_PATH)
      } else if (form.dataset.form === 'remove-user') {
        const chatId = Number(form.dataset.chatId)
        await ChatAPI.removeUsers(chatId, [Number(values.userId)])
        this.closeChatModal('remove-user')
        await this.render(CHATS_PAGE_PATH)
      } else if (form.dataset.form === 'delete-chat') {
        const chatId = Number(form.dataset.chatId)
        await ChatAPI.delete(chatId)
        this.selectedChatId = null
        sessionStorage.removeItem('selectedChatId')
        this.closeChatModal('delete-chat')
        await this.render(CHATS_PAGE_PATH)
      } else if (location.pathname === SIGN_IN_PAGE_PATH) {
        await AuthAPI.signIn(values)
        await this.verifyAuthSession()
        Router.getInstance().setAuthenticated(true)
        Router.getInstance().go(CHATS_PAGE_PATH)
      } else if (location.pathname === SIGN_UP_PAGE_PATH) {
        if (values.password !== values.password_check)
          throw new Error('Пароли не совпадают')
        const credentials = { login: values.login, password: values.password }
        delete values.password_check
        await AuthAPI.signUp(values)
        try {
          await AuthAPI.current()
        } catch (error) {
          if (!(error instanceof APIError) || error.status !== 401) throw error
          await AuthAPI.signIn(credentials)
          await this.verifyAuthSession()
        }
        Router.getInstance().setAuthenticated(true)
        Router.getInstance().go(CHATS_PAGE_PATH)
      } else if (form.dataset.form === 'profile') {
        await UserAPI.update(values)
        Router.getInstance().go(PROFILE_PAGE_PATH)
      } else if (form.dataset.form === 'password') {
        if (values.newPassword !== values.newPasswordCheck)
          throw new Error('Пароли не совпадают')
        await UserAPI.updatePassword({
          oldPassword: values.oldPassword,
          newPassword: values.newPassword,
        })
        Router.getInstance().go(PROFILE_PAGE_PATH)
      }
    } catch (error) {
      if (
        form.dataset.form === 'add-user' ||
        form.dataset.form === 'create-chat' ||
        form.dataset.form === 'remove-user' ||
        form.dataset.form === 'delete-chat'
      ) {
        this.showModalError(
          form,
          error instanceof Error
            ? error.message
            : 'Не удалось выполнить запрос',
        )
      } else {
        this.showFormError(
          form,
          error instanceof Error
            ? error.message
            : 'Не удалось выполнить запрос',
        )
      }
    }
  }

  private handleClick = async (event: MouseEvent) => {
    const target = event.target
    if (!(target instanceof Element)) return
    for (const kind of [
      'add-user',
      'create-chat',
      'remove-user',
      'delete-chat',
    ] as const) {
      const modal = this.appElement.querySelector<HTMLElement>(
        `[data-${kind}-modal]`,
      )
      if (modal && target === modal) {
        this.closeChatModal(kind)
        return
      }
    }
    const avatarModal = this.appElement.querySelector<HTMLElement>(
      '[data-avatar-modal]',
    )
    if (avatarModal && target === avatarModal) {
      this.closeAvatarModal()
      return
    }
    const chatAvatarModal = this.appElement.querySelector<HTMLElement>(
      '[data-chat-avatar-modal]',
    )
    if (chatAvatarModal && target === chatAvatarModal) {
      this.closeChatAvatarModal()
      return
    }
    if (!target.closest('.chat__menu-wrap')) this.closeChatMenus()
    const actionElement = target.closest<HTMLElement>('[data-action]')
    if (!actionElement) return
    const action = actionElement.dataset.action
    if (
      action === 'open-add-user' ||
      action === 'open-remove-user' ||
      action === 'open-delete-chat'
    ) {
      this.closeChatMenus()
    }
    try {
      if (action === 'logout') {
        await AuthAPI.logout()
        Router.getInstance().setAuthenticated(false)
        Router.getInstance().go(SIGN_IN_PAGE_PATH)
      } else if (action === 'open-chat') {
        this.selectedChatId = Number(actionElement.dataset.chatId)
        sessionStorage.setItem('selectedChatId', String(this.selectedChatId))
        this.chatMessages = []
        this.disconnectChat()
        await this.render(CHATS_PAGE_PATH)
      } else if (action === 'open-add-user') {
        this.selectedChatId = Number(actionElement.dataset.chatId)
        this.openChatModal('add-user')
      } else if (action === 'open-create-chat') {
        this.openChatModal('create-chat')
      } else if (action === 'close-create-chat') {
        this.closeChatModal('create-chat')
      } else if (action === 'close-add-user') {
        this.closeChatModal('add-user')
      } else if (action === 'close-remove-user') {
        this.closeChatModal('remove-user')
      } else if (action === 'close-delete-chat') {
        this.closeChatModal('delete-chat')
      } else if (action === 'toggle-chat-menu') {
        const menu =
          actionElement.parentElement?.querySelector<HTMLElement>(
            '[data-chat-menu]',
          )
        const expanded = actionElement.getAttribute('aria-expanded') === 'true'
        if (menu) menu.hidden = expanded
        actionElement.setAttribute('aria-expanded', String(!expanded))
      } else if (action === 'open-delete-chat') {
        const chatId = Number(actionElement.dataset.chatId)
        this.openChatModal('delete-chat')
        const form = this.appElement.querySelector<HTMLFormElement>(
          '[data-form="delete-chat"]',
        )
        if (form) form.dataset.chatId = String(chatId)
      } else if (action === 'open-remove-user') {
        const chatId = Number(actionElement.dataset.chatId)
        this.selectedChatId = chatId
        this.openChatModal('remove-user')
        const form = this.appElement.querySelector<HTMLFormElement>(
          '[data-form="remove-user"]',
        )
        if (form) form.dataset.chatId = String(chatId)
        const submit = form?.querySelector<HTMLButtonElement>(
          'button[type="submit"]',
        )
        if (submit) submit.disabled = true
        try {
          const [users, currentUser] = await Promise.all([
            ChatAPI.users(chatId),
            AuthAPI.current(),
          ])
          const participants = users.filter(
            (user) => user.id !== currentUser.id,
          )
          const select = form?.querySelector<HTMLSelectElement>(
            'select[name="userId"]',
          )
          if (!participants.length)
            throw new Error('В чате нет участников для удаления')
          if (select) {
            select.replaceChildren(
              ...participants.map((user) => {
                const option = document.createElement('option')
                option.value = String(user.id)
                option.textContent =
                  user.display_name || `${user.first_name} ${user.second_name}`
                return option
              }),
            )
          }
          if (submit) submit.disabled = false
        } catch (error) {
          if (form)
            this.showModalError(
              form,
              error instanceof Error
                ? error.message
                : 'Не удалось загрузить участников чата',
            )
        }
      } else if (action === 'open-avatar-modal') {
        this.appElement
          .querySelector<HTMLElement>('[data-avatar-modal]')
          ?.removeAttribute('hidden')
      } else if (action === 'close-avatar-modal') {
        this.closeAvatarModal()
      } else if (action === 'upload-avatar') {
        await this.uploadAvatar()
      } else if (action === 'open-chat-avatar-modal') {
        this.selectedChatId = Number(actionElement.dataset.chatId)
        this.resetChatAvatarSelection()
        this.appElement
          .querySelector<HTMLElement>('[data-chat-avatar-modal]')
          ?.removeAttribute('hidden')
      } else if (action === 'close-chat-avatar-modal') {
        this.closeChatAvatarModal()
      } else if (action === 'upload-chat-avatar') {
        await this.uploadChatAvatar()
      }
    } catch (error) {
      window.alert(
        error instanceof APIError
          ? error.message
          : 'Не удалось выполнить запрос',
      )
    }
  }

  private handleChange = (event: Event) => {
    const input = event.target
    if (
      input instanceof HTMLInputElement &&
      input.dataset.action === 'chat-avatar-file'
    ) {
      const file = input.files?.[0]
      if (file && this.selectedChatId !== null) {
        this.chatAvatarFile = file
        const filename = this.appElement.querySelector<HTMLElement>(
          '[data-chat-avatar-filename]',
        )
        if (filename) filename.textContent = file.name
        const submit = this.appElement.querySelector<HTMLButtonElement>(
          '[data-action="upload-chat-avatar"]',
        )
        if (submit) submit.disabled = false
        const error = this.appElement.querySelector<HTMLElement>(
          '[data-chat-avatar-error]',
        )
        if (error) {
          error.textContent = ''
          error.hidden = true
        }
      }
      return
    }
    if (
      !(input instanceof HTMLInputElement) ||
      input.dataset.action !== 'avatar-file'
    )
      return
    const file = input.files?.[0]
    if (!file) return
    this.avatarFile = file
    const filename = this.appElement.querySelector<HTMLElement>(
      '[data-avatar-filename]',
    )
    if (filename) filename.textContent = file.name
    const submit = this.appElement.querySelector<HTMLButtonElement>(
      '[data-action="upload-avatar"]',
    )
    if (submit) submit.disabled = false
    const error = this.appElement.querySelector<HTMLElement>(
      '[data-avatar-error]',
    )
    if (error) {
      error.textContent = ''
      error.hidden = true
    }
  }

  private handleKeydown = (event: KeyboardEvent) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.isComposing &&
      event.target instanceof HTMLTextAreaElement &&
      event.target.name === 'message'
    ) {
      event.preventDefault()
      event.target.form?.requestSubmit()
      return
    }
    if (
      (event.key === 'Enter' || event.key === ' ') &&
      event.target instanceof HTMLElement &&
      event.target.matches('[data-action="open-chat"]')
    ) {
      event.preventDefault()
      event.target.click()
    }
    if (event.key !== 'Escape') return
    this.closeChatMenus()
    if (this.appElement.querySelector('[data-avatar-modal]:not([hidden])'))
      this.closeAvatarModal()
    if (this.appElement.querySelector('[data-chat-avatar-modal]:not([hidden])'))
      this.closeChatAvatarModal()
    if (this.appElement.querySelector('[data-add-user-modal]:not([hidden])'))
      this.closeChatModal('add-user')
    if (this.appElement.querySelector('[data-create-chat-modal]:not([hidden])'))
      this.closeChatModal('create-chat')
    if (this.appElement.querySelector('[data-remove-user-modal]:not([hidden])'))
      this.closeChatModal('remove-user')
    if (this.appElement.querySelector('[data-delete-chat-modal]:not([hidden])'))
      this.closeChatModal('delete-chat')
  }

  constructor() {
    const element = document.getElementById('app')
    if (!element) throw Error('app not found')
    this.appElement = element
    this.view = new AppView(element)
    element.addEventListener('blur', this.handleFieldBlur, true)
    element.addEventListener('input', this.handleFieldInput)
    element.addEventListener('submit', this.handleFormSubmit)
    element.addEventListener('click', this.handleClick)
    element.addEventListener('change', this.handleChange)
    element.addEventListener('keydown', this.handleKeydown)
  }

  async render(path = location.pathname): Promise<void> {
    if (path !== CHATS_PAGE_PATH) this.disconnectChat()
    try {
      const isSignInPage = path === SIGN_IN_PAGE_PATH
      const isSignUpPage = path === SIGN_UP_PAGE_PATH
      if (isSignInPage || isSignUpPage) {
        this.view.render('auth', {
          formTitle: isSignInPage ? 'Вход' : 'Регистрация',
          formFields: isSignInPage ? signInFormFields : signUnFormFields,
          submitButtonLabel: isSignInPage
            ? 'Авторизоваться'
            : 'Зарегистрироваться',
          redirectButtonLabel: isSignInPage ? 'Нет аккаунта?' : 'Войти',
          redirectPath: isSignInPage ? SIGN_UP_PAGE_PATH : SIGN_IN_PAGE_PATH,
          authMode: isSignInPage ? 'sign-in' : 'sign-up',
        })
      } else if (path === PROFILE_PAGE_PATH) {
        this.view.render('profile', {
          user: this.profileView(await AuthAPI.current()),
        })
      } else if (path === EDIT_PROFILE_PAGE_PATH) {
        const user = await AuthAPI.current()
        this.view.render('editProfile', {
          formFields: editProfileFormFields({
            email: user.email,
            login: user.login,
            firstName: user.first_name,
            lastName: user.second_name,
            phone: user.phone,
            displayName: user.display_name ?? '',
          }),
        })
      } else if (path === EDIT_PASSWORD_PAGE_PATH) {
        this.view.render('editPassword', { formFields: editPasswordFormFields })
      } else if (path === CHATS_PAGE_PATH) {
        const chats = await ChatAPI.list()
        if (
          this.selectedChatId !== null &&
          !chats.some((chat) => chat.id === this.selectedChatId)
        )
          this.selectedChatId = null
        if (this.selectedChatId === null)
          sessionStorage.removeItem('selectedChatId')
        const activeChat = chats.find((chat) => chat.id === this.selectedChatId)
        this.view.render('chats', {
          chats: chats.map((chat) => this.chatView(chat)),
          activeChat: activeChat ? this.chatView(activeChat) : null,
          messages: this.chatMessages.map((message) =>
            this.messageView(message),
          ),
        })
        if (activeChat) void this.connectToChat(activeChat.id)
        else this.disconnectChat()
      } else if (path === SERVER_ERROR_PAGE_PATH) {
        this.disconnectChat()
        this.view.render('serverError')
      } else {
        this.disconnectChat()
        this.view.render('notFound')
      }
      this.appElement
        .querySelectorAll<HTMLFormElement>(this.formSelector)
        .forEach((form) => {
          form.noValidate = true
        })
    } catch (error) {
      if (path === CHATS_PAGE_PATH) this.disconnectChat()
      if (
        error instanceof APIError &&
        error.status === 401 &&
        path !== SIGN_IN_PAGE_PATH &&
        path !== SIGN_UP_PAGE_PATH
      ) {
        Router.getInstance().setAuthenticated(false)
        Router.getInstance().go(SIGN_IN_PAGE_PATH)
        return
      }
      if (path !== SERVER_ERROR_PAGE_PATH) this.view.render('serverError')
      else throw error
    }
  }

  private async verifyAuthSession() {
    try {
      await AuthAPI.current()
    } catch (error) {
      if (error instanceof APIError && error.status === 401) {
        throw new Error(
          'Вход принят, но сессия не сохранилась. Возможно, браузер блокирует cookie для ya-praktikum.tech. Разрешите cookie для сайта и попробуйте снова.',
          { cause: error },
        )
      }
      throw error
    }
  }

  private profileView(user: User) {
    const displayName =
      user.display_name || `${user.first_name} ${user.second_name}`
    return {
      name: displayName,
      initials: `${user.first_name?.[0] ?? ''}${user.second_name?.[0] ?? ''}`,
      email: user.email,
      login: user.login,
      firstName: user.first_name,
      lastName: user.second_name,
      phone: user.phone,
      avatarUrl: user.avatar
        ? `https://ya-praktikum.tech/api/v2/resources${user.avatar}`
        : '',
    }
  }

  private chatView(chat: Chat) {
    return {
      id: chat.id,
      title: chat.title,
      avatarInitials: chat.title.slice(0, 1).toUpperCase(),
      avatarUrl: chat.avatar
        ? `https://ya-praktikum.tech/api/v2/resources${chat.avatar}`
        : '',
      isActive: chat.id === this.selectedChatId,
      last_message: chat.last_message ?? { time: '', content: 'Нет сообщений' },
    }
  }

  private messageView(message: ChatMessageData) {
    const date = new Date(message.time)
    const participant = this.chatParticipants.find(
      (user) => user.id === message.user_id,
    )
    const name =
      participant?.display_name ||
      participant?.login ||
      (message.user_id === this.currentUserId
        ? 'Вы'
        : `Пользователь ${message.user_id}`)
    return {
      content: message.content,
      isOwn: message.user_id === this.currentUserId,
      name,
      avatarUrl: participant?.avatar
        ? `https://ya-praktikum.tech/api/v2/resources${participant.avatar}`
        : '',
      initials: Array.from(name).slice(0, 2).join('').toLocaleUpperCase(),
      time: Number.isNaN(date.getTime())
        ? message.time
        : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }
  }

  private async connectToChat(chatId: number) {
    if (this.socketChatId === chatId && this.chatSocket) return
    this.disconnectChat()
    const requestId = ++this.socketRequest
    this.socketChatId = chatId
    this.chatMessages = []
    this.renderChatStatus('connecting')
    try {
      const [user, { token }, participants] = await Promise.all([
        AuthAPI.current(),
        ChatAPI.token(chatId),
        ChatAPI.users(chatId).catch(() => []),
      ])
      if (requestId !== this.socketRequest || this.socketChatId !== chatId)
        return
      this.currentUserId = user.id
      this.chatParticipants = participants
      this.chatSocket = new ChatSocket(
        user.id,
        chatId,
        token,
        (messages, replace) => {
          if (this.socketChatId !== chatId) return
          if (replace) {
            this.chatMessages = messages
          } else if (
            !this.chatMessages.some((item) => item.id === messages[0]?.id)
          ) {
            this.chatMessages = [...this.chatMessages, ...messages].sort(
              (left, right) => left.id - right.id,
            )
          }
          this.renderChatMessages()
        },
        (status) => this.renderChatStatus(status),
      )
    } catch {
      if (requestId === this.socketRequest)
        this.renderChatStatus('Не удалось подключиться к чату')
    }
  }

  private disconnectChat() {
    this.socketRequest += 1
    if (this.chatStatusTimer !== null) clearTimeout(this.chatStatusTimer)
    this.chatStatusTimer = null
    this.chatSocket?.close()
    this.chatSocket = null
    this.socketChatId = null
    this.chatParticipants = []
    this.renderChatStatus('connected')
  }

  private renderChatMessages() {
    const section =
      this.appElement.querySelector<HTMLElement>('.chat__messages')
    if (!section) return
    const date = section.querySelector<HTMLElement>('[data-chat-date]')
    section.replaceChildren(...(date ? [date] : []))
    this.chatMessages.forEach((message) => {
      const view = this.messageView(message)
      const item = document.createElement('div')
      item.className = `message${view.isOwn ? ' message--own' : ''}`
      if (!view.isOwn) {
        const avatar = document.createElement('span')
        avatar.className = 'message__avatar'
        avatar.setAttribute('aria-hidden', 'true')
        if (view.avatarUrl) {
          const image = document.createElement('img')
          image.src = view.avatarUrl
          image.alt = ''
          avatar.append(image)
        } else {
          avatar.textContent = view.initials
        }
        item.append(avatar)
      }
      const messageContent = document.createElement('div')
      messageContent.className = 'message__content'
      if (!view.isOwn) {
        const name = document.createElement('span')
        name.className = 'message__author'
        name.textContent = view.name
        messageContent.append(name)
      }
      const bubble = document.createElement('div')
      bubble.className = 'message__bubble'
      const content = document.createElement('p')
      content.className = 'message__text'
      content.textContent = view.content
      const time = document.createElement('time')
      time.className = 'message__time'
      time.textContent = view.time
      bubble.append(content, time)
      messageContent.append(bubble)
      item.append(messageContent)
      section.append(item)
    })
    section.scrollTop = section.scrollHeight
  }

  private renderChatStatus(status: string) {
    const label: Record<string, string> = {
      connecting: 'Подключение…',
      connected: '',
      disconnected: 'Соединение потеряно. Переподключаемся…',
      error: 'Ошибка соединения',
    }
    const statusElement =
      this.appElement.querySelector<HTMLElement>('[data-chat-status]')
    if (!statusElement) return
    if (status === 'connecting') {
      if (
        this.chatStatusTimer !== null ||
        statusElement.textContent === label.connecting
      )
        return
      statusElement.textContent = ''
      this.chatStatusTimer = setTimeout(() => {
        statusElement.textContent = label.connecting
        this.chatStatusTimer = null
      }, 600)
      return
    }
    if (this.chatStatusTimer !== null) clearTimeout(this.chatStatusTimer)
    this.chatStatusTimer = null
    statusElement.textContent = label[status] ?? status
  }

  private async addUser(login: string) {
    if (this.selectedChatId === null)
      throw new Error('Сначала откройте групповой чат')
    const users = await UserSearchAPI.byLogin(login)
    const user = users.find(
      (item) => item.login.toLocaleLowerCase() === login.toLocaleLowerCase(),
    )
    if (!user) throw new Error('Пользователь с таким логином не найден')
    await ChatAPI.addUsers(this.selectedChatId, [user.id])
    this.closeChatModal('add-user')
    await this.render(CHATS_PAGE_PATH)
  }

  private showFormError(form: HTMLFormElement, message: string) {
    let error = form.querySelector<HTMLElement>('[data-error]')
    if (!error) {
      error = document.createElement('p')
      error.dataset.error = 'true'
      error.className = 'form-error'
      error.setAttribute('role', 'alert')
      form.append(error)
    }
    error.textContent = message
  }

  private showModalError(form: HTMLFormElement, message: string) {
    const error = form.querySelector<HTMLElement>('[data-modal-error]')
    if (error) {
      error.textContent = message
      error.hidden = false
    }
  }

  private closeChatMenus() {
    this.appElement
      .querySelectorAll<HTMLElement>('[data-chat-menu]')
      .forEach((menu) => {
        menu.hidden = true
      })
    this.appElement
      .querySelectorAll<HTMLButtonElement>('[data-action="toggle-chat-menu"]')
      .forEach((button) => {
        button.setAttribute('aria-expanded', 'false')
      })
  }

  private openChatModal(
    kind: 'add-user' | 'create-chat' | 'remove-user' | 'delete-chat',
  ) {
    const modal = this.appElement.querySelector<HTMLElement>(
      `[data-${kind}-modal]`,
    )
    if (!modal) return
    modal.hidden = false
    const form = modal.querySelector<HTMLFormElement>('form')
    const error = form?.querySelector<HTMLElement>('[data-modal-error]')
    if (error) {
      error.textContent = ''
      error.hidden = true
    }
    if (kind === 'add-user')
      form?.querySelector<HTMLInputElement>('input[name="login"]')?.focus()
    if (kind === 'create-chat')
      form?.querySelector<HTMLInputElement>('input[name="title"]')?.focus()
  }

  private closeChatModal(
    kind: 'add-user' | 'create-chat' | 'remove-user' | 'delete-chat',
  ) {
    const modal = this.appElement.querySelector<HTMLElement>(
      `[data-${kind}-modal]`,
    )
    if (modal) modal.hidden = true
    const form = modal?.querySelector<HTMLFormElement>('form')
    form?.reset()
    const error = form?.querySelector<HTMLElement>('[data-modal-error]')
    if (error) {
      error.textContent = ''
      error.hidden = true
    }
    if (kind === 'delete-chat' && form) delete form.dataset.chatId
    if (kind === 'remove-user' && form) delete form.dataset.chatId
  }

  private closeAvatarModal() {
    this.appElement
      .querySelector<HTMLElement>('[data-avatar-modal]')
      ?.setAttribute('hidden', '')
    this.resetAvatarSelection()
  }

  private resetAvatarSelection() {
    this.avatarFile = null
    const input = this.appElement.querySelector<HTMLInputElement>(
      '[data-action="avatar-file"]',
    )
    if (input) input.value = ''
    const filename = this.appElement.querySelector<HTMLElement>(
      '[data-avatar-filename]',
    )
    if (filename) filename.textContent = 'Выбрать файл на компьютере'
    const submit = this.appElement.querySelector<HTMLButtonElement>(
      '[data-action="upload-avatar"]',
    )
    if (submit) submit.disabled = true
    const error = this.appElement.querySelector<HTMLElement>(
      '[data-avatar-error]',
    )
    if (error) {
      error.textContent = ''
      error.hidden = true
    }
  }

  private async uploadAvatar() {
    if (!this.avatarFile) return
    const body = new FormData()
    body.append('avatar', this.avatarFile)
    const error = this.appElement.querySelector<HTMLElement>(
      '[data-avatar-error]',
    )
    try {
      await UserAPI.updateAvatar(body)
      this.avatarFile = null
      await this.render(PROFILE_PAGE_PATH)
    } catch (reason) {
      this.resetAvatarSelection()
      if (error) {
        error.textContent =
          reason instanceof Error ? reason.message : 'Не удалось загрузить файл'
        error.hidden = false
      }
    }
  }

  private async uploadChatAvatar() {
    if (!this.chatAvatarFile || this.selectedChatId === null) return
    const error = this.appElement.querySelector<HTMLElement>(
      '[data-chat-avatar-error]',
    )
    try {
      await ChatAPI.updateAvatar(this.selectedChatId, this.chatAvatarFile)
      this.chatAvatarFile = null
      await this.render(CHATS_PAGE_PATH)
    } catch (reason) {
      if (error) {
        error.textContent =
          reason instanceof Error
            ? reason.message
            : 'Не удалось загрузить картинку чата'
        error.hidden = false
      }
    }
  }

  private closeChatAvatarModal() {
    this.appElement
      .querySelector<HTMLElement>('[data-chat-avatar-modal]')
      ?.setAttribute('hidden', '')
    this.resetChatAvatarSelection()
  }

  private resetChatAvatarSelection() {
    this.chatAvatarFile = null
    const input = this.appElement.querySelector<HTMLInputElement>(
      '[data-action="chat-avatar-file"]',
    )
    if (input) input.value = ''
    const filename = this.appElement.querySelector<HTMLElement>(
      '[data-chat-avatar-filename]',
    )
    if (filename) filename.textContent = 'Выбрать файл на компьютере'
    const submit = this.appElement.querySelector<HTMLButtonElement>(
      '[data-action="upload-chat-avatar"]',
    )
    if (submit) submit.disabled = true
    const error = this.appElement.querySelector<HTMLElement>(
      '[data-chat-avatar-error]',
    )
    if (error) {
      error.textContent = ''
      error.hidden = true
    }
  }
}
