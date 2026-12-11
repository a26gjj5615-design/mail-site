require('dotenv').config();
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const MemoryStore = require('memorystore')(session);
const helmet = require('helmet');
const { google } = require('googleapis');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error('Set SESSION_SECRET to a random value of at least 32 characters.');
}
if (isProduction) app.set('trust proxy', 1);

const oauthConfigured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI);
const scopes = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.send',
];
function createOAuthClient() {
  if (!oauthConfigured) {
    const error = new Error('Google OAuth is not configured. Set the Google OAuth environment variables.');
    error.status = 503;
    throw error;
  }
  return new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.GOOGLE_REDIRECT_URI);
}

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
    },
  },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));
app.use(express.json({ limit: '32kb' }));
app.use(session({
  name: 'moru.sid',
  secret: sessionSecret,
  store: new MemoryStore({ checkPeriod: 15 * 60 * 1000, ttl: 8 * 60 * 60 * 1000 }),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProduction, maxAge: 8 * 60 * 60 * 1000 },
}));

function requireSameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (origin && origin !== `${req.protocol}://${req.get('host')}`) {
    return res.status(403).json({ error: '요청 출처를 확인할 수 없습니다.' });
  }
  next();
}
function requireGoogleSession(req, res, next) {
  if (!req.session.googleTokens || !req.session.profile) {
    return res.status(401).json({ error: 'Google 계정을 먼저 연결해 주세요.' });
  }
  next();
}
function getAuthorizedClient(req) {
  const auth = createOAuthClient();
  auth.setCredentials(req.session.googleTokens);
  auth.on('tokens', tokens => {
    req.session.googleTokens = { ...req.session.googleTokens, ...tokens };
    req.session.save(error => {
      if (error) console.error('Unable to save refreshed Google session:', error.message);
    });
  });
  return auth;
}
function decodeBase64Url(value) {
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}
function decodeHeader(value = '') {
  return value.replace(/=\?([^?]+)\?([bq])\?([^?]+)\?=/gi, (whole, charset, encoding, text) => {
    try {
      const bytes = encoding.toLowerCase() === 'b'
        ? Buffer.from(text, 'base64')
        : Buffer.from(text.replace(/_/g, ' ').replace(/=([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'binary');
      return new TextDecoder(charset).decode(bytes);
    } catch {
      return whole;
    }
  });
}
function collectBody(part, output = { plain: [], html: [] }) {
  if (!part) return output;
  const mimeType = (part.mimeType || '').toLowerCase();
  if (part.body && part.body.data) {
    const text = decodeBase64Url(part.body.data);
    if (mimeType === 'text/plain') output.plain.push(text);
    else if (mimeType === 'text/html') output.html.push(text.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&'));
  }
  for (const child of part.parts || []) collectBody(child, output);
  return output;
}
function summarizeMessage(message, paletteIndex = 0) {
  const payload = message.payload || {};
  const headers = Object.fromEntries((payload.headers || []).map(header => [header.name.toLowerCase(), header.value]));
  const from = decodeHeader(headers.from || '');
  const email = (from.match(/<([^>]+)>/) || [null, from])[1].trim();
  const sender = from.replace(/<[^>]+>/, '').replace(/^"|"$/g, '').trim() || email;
  const bodyParts = collectBody(payload);
  const body = bodyParts.plain.join('\n\n') || bodyParts.html.join('\n\n') || message.snippet || '';
  const labels = message.labelIds || [];
  const palette = [['#f5e1d7','#a05f45'],['#e4e1ff','#6858d8'],['#dceee9','#397363'],['#f4e3ef','#a25283'],['#e1eaf9','#4d6eaa'],['#f8ebcf','#9a7532']][paletteIndex % 6];
  const timestamp = Number(message.internalDate);
  const date = timestamp ? new Date(timestamp).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return {
    id: message.id,
    sender,
    email,
    initial: [...(sender || email)][0] || '?',
    color: palette[0],
    ink: palette[1],
    subject: decodeHeader(headers.subject || '(제목 없음)'),
    snippet: message.snippet || body.slice(0, 180),
    date,
    unread: labels.includes('UNREAD'),
    starred: labels.includes('STARRED'),
    body,
  };
}
function gmailFor(req) {
  return google.gmail({ version: 'v1', auth: getAuthorizedClient(req) });
}
function safeTimingEqual(left, right) {
  const a = Buffer.from(left || '');
  const b = Buffer.from(right || '');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.get('/auth/google', (req, res, next) => {
  try {
    const state = crypto.randomBytes(32).toString('base64url');
    req.session.oauthState = state;
    res.redirect(createOAuthClient().generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: scopes, state }));
  } catch (error) {
    next(error);
  }
});
app.get('/auth/google/callback', async (req, res, next) => {
  if (req.query.error) return res.redirect('/?auth=cancelled');
  if (!req.query.code || !safeTimingEqual(req.query.state, req.session.oauthState)) {
    return res.status(400).send('Google 인증 상태가 올바르지 않습니다. 다시 연결해 주세요.');
  }
  delete req.session.oauthState;
  try {
    const auth = createOAuthClient();
    const { tokens } = await auth.getToken(String(req.query.code));
    auth.setCredentials(tokens);
    const { data } = await google.oauth2({ version: 'v2', auth }).userinfo.get();
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.googleTokens = tokens;
    req.session.profile = { email: data.email, name: data.name || data.email };
    await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    res.redirect('/?connected=1');
  } catch (error) {
    console.error('Google OAuth callback failed:', error.message);
    res.redirect('/?auth=failed');
  }
});
app.get('/api/auth/status', (req, res) => {
  res.json({ connected: Boolean(req.session.profile), profile: req.session.profile || null });
});
app.post('/api/auth/logout', requireSameOrigin, (req, res, next) => {
  if (!req.session) return res.json({ ok: true });
  req.session.destroy(error => error ? next(error) : res.clearCookie('moru.sid', { httpOnly: true, sameSite: 'lax', secure: isProduction }).json({ ok: true }));
});
app.get('/api/messages', requireGoogleSession, async (req, res, next) => {
  const label = { inbox: 'INBOX', starred: 'STARRED', sent: 'SENT', drafts: 'DRAFT', trash: 'TRASH' }[req.query.folder || 'inbox'];
  if (!label) return res.status(400).json({ error: '지원하지 않는 편지함입니다.' });
  try {
    const gmail = gmailFor(req);
    const { data } = await gmail.users.messages.list({ userId: 'me', labelIds: [label], maxResults: 30 });
    const messages = await Promise.all((data.messages || []).map(async (item, index) => {
      const response = await gmail.users.messages.get({ userId: 'me', id: item.id, format: 'full' });
      return summarizeMessage(response.data, index);
    }));
    res.json({ messages });
  } catch (error) {
    next(error);
  }
});
app.post('/api/messages/:id/action', requireSameOrigin, requireGoogleSession, async (req, res, next) => {
  const { action } = req.body;
  const changes = {
    star: { addLabelIds: ['STARRED'] },
    unstar: { removeLabelIds: ['STARRED'] },
    read: { removeLabelIds: ['UNREAD'] },
    unread: { addLabelIds: ['UNREAD'] },
    archive: { removeLabelIds: ['INBOX'] },
  };
  if (action === 'trash') {
    try {
      await gmailFor(req).users.messages.trash({ userId: 'me', id: req.params.id });
      return res.json({ ok: true });
    } catch (error) {
      return next(error);
    }
  }
  if (!changes[action]) return res.status(400).json({ error: '지원하지 않는 메일 작업입니다.' });
  try {
    await gmailFor(req).users.messages.modify({ userId: 'me', id: req.params.id, requestBody: changes[action] });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});
app.post('/api/messages', requireSameOrigin, requireGoogleSession, async (req, res, next) => {
  const to = typeof req.body.to === 'string' ? req.body.to.trim() : '';
  const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '';
  const body = typeof req.body.body === 'string' ? req.body.body : '';
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to) || /[\r\n]/.test(subject) || !subject || !body.trim() || subject.length > 998 || body.length > 50000) {
    return res.status(400).json({ error: '받는 사람, 제목, 메일 내용을 확인해 주세요.' });
  }
  const encodedSubject = Buffer.from(subject, 'utf8').toString('base64');
  const raw = [
    `To: ${to}`,
    `Subject: =?UTF-8?B?${encodedSubject}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(body, 'utf8').toString('base64'),
  ].join('\r\n');
  try {
    await gmailFor(req).users.messages.send({ userId: 'me', requestBody: { raw: Buffer.from(raw).toString('base64url') } });
    res.status(202).json({ ok: true });
  } catch (error) {
    next(error);
  }
});

app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/styles.css', (req, res) => res.sendFile(path.join(__dirname, 'styles.css')));
app.get('/app.js', (req, res) => res.sendFile(path.join(__dirname, 'app.js')));
app.use((req, res) => res.status(404).json({ error: '요청한 주소를 찾을 수 없습니다.' }));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number(error.status) >= 400 && Number(error.status) < 500 ? Number(error.status) : 500;
  if (status === 500) console.error('Request failed:', error.message);
  res.status(status).json({ error: status === 500 ? '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' : error.message });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Moru Mail is listening on port ${port}`));
