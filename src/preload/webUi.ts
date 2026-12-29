import { ipcRenderer } from 'electron'

/**
 * Runs only in the embedded device Web UI view. It observes the device login
 * form and forwards a successful-looking submit to the main process, which
 * decides whether the user opted in to encrypted credential saving.
 *
 * The password never crosses into the PA Desktop Console renderer.
 */
let lastSignature = ''
let lastSentAt = 0

const sendLogin = (): void => {
  const user = document.getElementById('user')
  const pass = document.getElementById('passwd')
  if (!(user instanceof HTMLInputElement) || !(pass instanceof HTMLInputElement)) return
  const username = user.value.trim()
  const password = pass.value
  if (!username || !password) return
  const signature = `${username}\u0000${password}`
  const now = Date.now()
  if (signature === lastSignature && now - lastSentAt < 2000) return
  lastSignature = signature
  lastSentAt = now
  ipcRenderer.send('webui:login-submit', { username, password })
}

document.addEventListener(
  'submit',
  (event) => {
    const form = event.target
    if (!(form instanceof HTMLFormElement)) return
    if (!form.querySelector('#user') || !form.querySelector('#passwd')) return
    sendLogin()
  },
  true
)

document.addEventListener(
  'click',
  (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    if (!target.closest('#submit')) return
    sendLogin()
  },
  true
)
