const messages = [];
let activeFolder = 'inbox';
let selectedId = null;
let connected = false;
const list = document.querySelector('#message-list');
const panel = document.querySelector('#reading-panel');
const mainPanel = document.querySelector('.main-panel');
const toastElement = document.querySelector('#toast');
let toastTimer;
const folders = { inbox: '받은편지함', starred: '별표 편지함', sent: '보낸편지함', drafts: '임시보관함', trash: '휴지통' };
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
function showToast(message) {
  toastElement.textContent = message;
  toastElement.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastElement.classList.remove('show'), 2600);
}
async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '요청을 처리하지 못했습니다.');
  return data;
}
function renderList() {
  const query = document.querySelector('#search-input').value.trim().toLocaleLowerCase();
  const shown = messages.filter(message => !query || [message.sender, message.email, message.subject, message.snippet, message.body].join(' ').toLocaleLowerCase().includes(query));
  list.innerHTML = shown.map(message => `<article class="message-row ${message.unread ? 'unread' : ''} ${selectedId === message.id ? 'selected' : ''}" role="listitem" data-id="${escapeHtml(message.id)}"><input type="checkbox" class="message-check" aria-label="${escapeHtml(message.subject)} 선택"><span class="sender-avatar" style="background:${escapeHtml(message.color)};color:${escapeHtml(message.ink)}">${escapeHtml(message.initial)}</span><div class="message-main"><div class="sender-line"><span class="sender">${escapeHtml(message.sender)}</span><span class="sender-email">${escapeHtml(message.email)}</span></div><p class="subject">${escapeHtml(message.subject)}</p><p class="snippet">${escapeHtml(message.snippet)}</p></div><div class="message-meta"><time class="message-date">${escapeHtml(message.date)}</time><button class="star-button ${message.starred ? 'starred' : ''}" data-star="${escapeHtml(message.id)}" aria-label="${message.starred ? '별표 해제' : '별표 추가'}" title="별표"><svg><use href="#i-star"/></svg></button></div></article>`).join('');
  const needsConnection = !connected;
  document.querySelector('#empty-state').hidden = shown.length > 0;
  document.querySelector('#empty-title').textContent = needsConnection ? 'Gmail 계정을 연결해 주세요' : '메일이 없어요';
  document.querySelector('#empty-copy').textContent = needsConnection ? 'Google 계정으로 안전하게 로그인하면 실제 메일을 불러옵니다.' : '다른 편지함을 확인하거나 검색어를 바꿔보세요.';
  document.querySelector('#empty-connect').hidden = connected;
  document.querySelector('#list-footer').textContent = shown.length ? `${shown.length}개의 메일` : '';
  document.querySelector('#total-count').textContent = shown.length ? `(${shown.length})` : '';
  document.querySelector('#inbox-count').textContent = activeFolder === 'inbox' ? messages.filter(message => message.unread).length || '' : '';
  document.querySelector('#folder-title').childNodes[0].textContent = folders[activeFolder] + ' ';
}
async function loadMessages() {
  if (!connected) { messages.length = 0; renderList(); return; }
  try {
    const data = await request(`/api/messages?folder=${encodeURIComponent(activeFolder)}`);
    messages.splice(0, messages.length, ...data.messages);
    selectedId = null;
    renderList();
  } catch (error) { showToast(error.message); }
}
async function setAction(id, action) {
  await request(`/api/messages/${encodeURIComponent(id)}/action`, { method: 'POST', body: JSON.stringify({ action }) });
}
async function openMessage(id) {
  try {
    const message = messages.find(item => item.id === id);
    if (!message) return;
    if (message.unread) {
      await setAction(message.id, 'read');
      message.unread = false;
    }
    selectedId = id;
    renderList();
    panel.innerHTML = `<div class="reading-content"><div class="reading-top"><button class="icon-button back-to-list" aria-label="메일 목록으로 돌아가기">←</button><div class="reading-actions"><button class="icon-button action-archive" title="보관" aria-label="보관"><svg><use href="#i-archive"/></svg></button><button class="icon-button action-delete" title="휴지통으로 이동" aria-label="휴지통으로 이동"><svg><use href="#i-trash"/></svg></button></div></div><h2 class="reading-subject">${escapeHtml(message.subject)}</h2><div class="reading-person"><span class="sender-avatar" style="background:${escapeHtml(message.color)};color:${escapeHtml(message.ink)}">${escapeHtml(message.initial)}</span><div class="reading-person-copy"><strong>${escapeHtml(message.sender)}</strong><span>${escapeHtml(message.email)} → 나에게</span></div><time class="reading-date">${escapeHtml(message.date)}</time></div><div class="reading-body">${escapeHtml(message.body)}</div><button class="reply-button"><svg><use href="#i-reply"/></svg>답장</button></div>`;
    mainPanel.classList.add('reading-open');
    panel.querySelector('.back-to-list').addEventListener('click', () => mainPanel.classList.remove('reading-open'));
    panel.querySelector('.action-delete').addEventListener('click', async () => { try { await setAction(message.id, 'trash'); await loadMessages(); mainPanel.classList.remove('reading-open'); showToast('메일을 휴지통으로 이동했어요.'); } catch (error) { showToast(error.message); } });
    panel.querySelector('.action-archive').addEventListener('click', async () => { try { await setAction(message.id, 'archive'); await loadMessages(); mainPanel.classList.remove('reading-open'); showToast('메일을 보관했어요.'); } catch (error) { showToast(error.message); } });
    panel.querySelector('.reply-button').addEventListener('click', () => openCompose(message.email, `Re: ${message.subject}`));
  } catch (error) { showToast(error.message); }
}
function openCompose(to = '', subject = '') {
  document.querySelector('#compose-modal').hidden = false;
  document.querySelector('#compose-to').value = to;
  document.querySelector('#compose-subject').value = subject;
  document.querySelector('#compose-body').value = '';
  document.querySelector('#compose-status').textContent = '';
  document.querySelector('#compose-to').focus();
}
function closeCompose() { document.querySelector('#compose-modal').hidden = true; }
async function updateAccount() {
  try {
    const data = await request('/api/auth/status');
    connected = data.connected;
    document.querySelector('#account-connect').hidden = connected;
    document.querySelector('#account-logout').hidden = !connected;
    document.querySelector('#profile-avatar').hidden = !connected;
    document.querySelector('#profile-avatar').textContent = data.profile?.name?.[0] || 'G';
    document.querySelector('#profile-avatar').title = data.profile?.email || '';
    document.querySelector('#account-email').textContent = data.profile?.email || '없음';
    await loadMessages();
  } catch (error) { showToast(error.message); }
}
list.addEventListener('click', async event => {
  const star = event.target.closest('[data-star]');
  if (star) {
    event.stopPropagation();
    const message = messages.find(item => item.id === star.dataset.star);
    if (!message) return;
    try { await setAction(message.id, message.starred ? 'unstar' : 'star'); message.starred = !message.starred; if (activeFolder === 'starred' && !message.starred) await loadMessages(); else renderList(); }
    catch (error) { showToast(error.message); }
    return;
  }
  if (event.target.closest('.message-check')) return;
  const row = event.target.closest('.message-row');
  if (row) await openMessage(row.dataset.id);
});
document.querySelectorAll('.folder-link').forEach(button => button.addEventListener('click', async () => {
  activeFolder = button.dataset.folder;
  selectedId = null;
  document.querySelectorAll('.folder-link').forEach(item => item.classList.toggle('active', item === button));
  mainPanel.classList.remove('reading-open');
  await loadMessages();
  document.querySelector('#sidebar').classList.remove('open');
}));
document.querySelector('#search-input').addEventListener('input', renderList);
document.querySelector('#select-all').addEventListener('change', event => list.querySelectorAll('.message-check').forEach(check => { check.checked = event.target.checked; }));
function selectedMessages() { return [...list.querySelectorAll('.message-check:checked')].map(check => messages.find(item => item.id === check.closest('.message-row').dataset.id)).filter(Boolean); }
async function actOnSelected(action, message) {
  const selected = selectedMessages();
  if (!selected.length) return showToast('먼저 메일을 선택해 주세요.');
  try {
    await Promise.all(selected.map(item => setAction(item.id, action)));
    await loadMessages();
    showToast(message(selected.length));
  } catch (error) { showToast(error.message); }
}
document.querySelector('#mark-read').addEventListener('click', () => actOnSelected('read', count => `${count}개의 메일을 읽음으로 표시했어요.`));
document.querySelector('#delete-selected').addEventListener('click', () => actOnSelected('trash', count => `${count}개의 메일을 휴지통으로 이동했어요.`));
document.querySelector('#archive-selected').addEventListener('click', () => actOnSelected('archive', count => `${count}개의 메일을 보관했어요.`));
const modal = document.querySelector('#compose-modal');
document.querySelector('#compose-open').addEventListener('click', () => connected ? openCompose() : showToast('먼저 Google 계정을 연결해 주세요.'));
document.querySelector('#reading-compose').addEventListener('click', () => connected ? openCompose() : showToast('먼저 Google 계정을 연결해 주세요.'));
document.querySelector('#empty-connect').addEventListener('click', () => { window.location.href = '/auth/google'; });
document.querySelector('#compose-close').addEventListener('click', closeCompose);
modal.addEventListener('click', event => { if (event.target === modal) closeCompose(); });
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeCompose();
  if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) { event.preventDefault(); document.querySelector('#search-input').focus(); }
});
document.querySelector('#compose-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    await request('/api/messages', { method: 'POST', body: JSON.stringify({ to: document.querySelector('#compose-to').value.trim(), subject: document.querySelector('#compose-subject').value.trim(), body: document.querySelector('#compose-body').value }) });
    activeFolder = 'sent';
    document.querySelectorAll('.folder-link').forEach(item => item.classList.toggle('active', item.dataset.folder === 'sent'));
    closeCompose();
    await loadMessages();
    showToast('메일을 보냈어요.');
  } catch (error) { document.querySelector('#compose-status').textContent = error.message; }
  finally { button.disabled = false; }
});
document.querySelector('#account-logout').addEventListener('click', async () => {
  try {
    await request('/api/auth/logout', { method: 'POST' });
    connected = false;
    document.querySelector('#account-connect').hidden = false;
    document.querySelector('#account-logout').hidden = true;
    document.querySelector('#profile-avatar').hidden = true;
    document.querySelector('#account-email').textContent = '없음';
    await loadMessages();
    showToast('Google 계정 연결을 해제했어요.');
  } catch (error) { showToast(error.message); }
});
document.querySelector('#menu-toggle').addEventListener('click', () => document.querySelector('#sidebar').classList.toggle('open'));
updateAccount();
