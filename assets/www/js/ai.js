// AI agent transport: Gemini or any OpenAI-compatible endpoint.
export const PROVIDERS = {
  gemini: { label: 'Google Gemini', model: 'gemini-flash-lite-latest', base: '' },
  openrouter: { label: 'OpenRouter', model: 'google/gemini-2.0-flash-exp:free', base: 'https://openrouter.ai/api/v1' },
  custom: { label: 'Custom', model: '', base: 'https://api.openai.com/v1' }
};

async function post(url, body, headers, timeoutMs = 120000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try {
        const j = JSON.parse(text);
        msg = (j.error && (j.error.message || j.error.status)) || j.message || text;
      } catch (_) {}
      throw new Error(`${res.status}: ${String(msg).slice(0, 400)}`);
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

// Google retires model ids for new keys without notice; these aliases always point at a live model.
export const GEMINI_ALIASES = ['gemini-flash-lite-latest', 'gemini-flash-latest'];

// The model list reports no output modality, so text-only capability has to come from the id.
// Anything audio (tts, transcribe, live), image (image, imagen, nano-banana), music (lyria),
// embeddings, and the agent/robot APIs that never answer a plain generateContent text call is
// dropped, because picking one only produces a 400 the user cannot act on.
const NON_TEXT_ID = /(?:^|[-_.])(tts|transcribe|image|imagen|nano-banana|lyria|embedding|aqa|veo|robotics|computer-use|deep-research|antigravity|live|native-audio|omni)(?:[-_.]|$)/i;

export function isTextModel(id) {
  const clean = String(id || '').replace(/^models\//, '').trim();
  return !!clean && !NON_TEXT_ID.test(clean);
}

// Sort out what went wrong, because each kind needs a different fix on screen.
export function modelErrorKind(message) {
  const s = String(message || '');
  if (/image input|does not support image|image is not supported|supports only text|only supports text/i.test(s)) return 'vision';
  if (/response modalities|responseModalities|only supports the interactions api|only supports interactions/i.test(s)) return 'modality';
  if (/no longer available|NOT_FOUND|is not found|does not exist/i.test(s)) return 'retired';
  if (/high demand|overloaded|UNAVAILABLE|\b503\b|try again later/i.test(s)) return 'busy';
  if (/quota|RESOURCE_EXHAUSTED|\b429\b/i.test(s)) return 'quota';
  return 'other';
}

// Gemini and Gemma chat models take images; the audio and agent ids never reach the picker.
export function supportsVision(id) {
  return /^(gemini|gemma)[-_]/i.test(String(id || '').replace(/^models\//, ''));
}

function codedError(message, code, model) {
  const e = new Error(message);
  e.code = code;
  if (model) e.model = String(model).replace(/^models\//, '');
  return e;
}

// One call the UI can use for every provider: returns {models:[{id,label,note}], canList}
export async function listModels({ provider, key, base }) {
  if (!key) throw new Error('Add an API key first.');
  if (provider === 'gemini') {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`);
    const text = await res.text();
    if (!res.ok) throw new Error(`${res.status}: ${String(apiMessage(text)).slice(0, 240)}`);
    const data = JSON.parse(text);
    const models = (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .filter((m) => isTextModel(m.name))
      .map((m) => ({
        id: String(m.name || '').replace(/^models\//, ''),
        label: m.displayName || String(m.name || '').replace(/^models\//, ''),
        note: [m.description && m.description !== m.displayName ? m.description : '', m.inputTokenLimit ? `${m.inputTokenLimit} in / ${m.outputTokenLimit || '?'} out tokens` : '']
          .filter(Boolean).join(' · ').slice(0, 160)
      }));
    return { models, canList: true };
  }
  const baseUrl = String(base || (PROVIDERS[provider] || {}).base || '').replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Set a base URL first.');
  const res = await fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${key}` } });
  const text = await res.text();
  if (res.status === 404 || res.status === 405 || res.status === 501) return { models: [], canList: false };
  if (!res.ok) throw new Error(`${res.status}: ${String(apiMessage(text)).slice(0, 240)}`);
  let data;
  try { data = JSON.parse(text); } catch (_) { return { models: [], canList: false }; }
  const rows = Array.isArray(data.data) ? data.data : Array.isArray(data.models) ? data.models : [];
  const models = rows
    .map((m) => ({
      id: String(m.id || m.name || '').replace(/^models\//, ''),
      label: m.display_name || m.displayName || String(m.id || m.name || '').replace(/^models\//, ''),
      note: [m.owned_by ? `owner: ${m.owned_by}` : '', m.description || ''].filter(Boolean).join(' · ').slice(0, 160)
    }))
    .filter((m) => m.id);
  return { models, canList: models.length > 0 };
}

function apiMessage(text) {
  try { const j = JSON.parse(text); return (j.error && (j.error.message || j.error.status)) || j.message || text; } catch (_) { return text; }
}

export async function listGeminiModels(key) {
  if (!key) throw new Error('Add an API key first.');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`);
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try { const j = JSON.parse(text); msg = (j.error && (j.error.message || j.error.status)) || text; } catch (_) {}
    throw new Error(`${res.status}: ${String(msg).slice(0, 300)}`);
  }
  const data = JSON.parse(text);
  return (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .filter((m) => isTextModel(m.name))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter(Boolean);
}

async function geminiOnce({ key, mdl, system, messages, temperature }) {
  const clean = String(mdl).replace(/^models\//, '').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(clean)}:generateContent?key=${encodeURIComponent(key)}`;
  const contents = messages.map((m) => {
    const parts = [];
    const text = String(m.content || '');
    if (text) parts.push({ text });
    // Photos ride along in the same turn as the words, as inline bytes. Nothing is uploaded anywhere else.
    for (const img of (m.images || [])) parts.push({ inline_data: { mime_type: img.mime || 'image/jpeg', data: img.data } });
    if (!parts.length) parts.push({ text: ' ' });
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });
  const data = await post(url, {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    // Ask for text explicitly. Without this a TTS model answers in audio and the reply looks empty,
    // with it the API says plainly that the model cannot do TEXT and the UI can offer another one.
    generationConfig: { temperature, maxOutputTokens: 8192, responseMimeType: 'application/json', responseModalities: ['TEXT'] }
  }, {});
  const cand = data.candidates && data.candidates[0];
  const parts = (cand && cand.content && cand.content.parts) || [];
  const text = parts.map((p) => p.text || '').join('');
  if (!text) throw new Error('Empty response from Gemini' + (cand && cand.finishReason ? ` (${cand.finishReason})` : ''));
  return text;
}

// A retired or unknown model id comes back as 404 NOT_FOUND; hop to a live alias instead of failing.
function looksRetired(msg) {
  return /no longer available|NOT_FOUND|is not found|not supported for generateContent|does not exist/i.test(String(msg));
}

export async function chatComplete({ provider, key, model, base, system, messages, temperature = 0.35 }) {
  if (!key) throw new Error('Add an API key first.');
  const prov = PROVIDERS[provider] || PROVIDERS.gemini;
  const mdl = (model || prov.model || '').trim();
  const t0 = Date.now();

  if (provider === 'gemini') {
    if (!mdl) throw new Error('Set a Gemini model name.');
    try {
      const text = await geminiOnce({ key, mdl, system, messages, temperature });
      return { text, model: mdl.replace(/^models\//, ''), provider: 'gemini', ms: Date.now() - t0 };
    } catch (err) {
      const kind = modelErrorKind(err.message);
      if (kind === 'modality') {
        // A different alias cannot fix this; only another model can, and the UI offers one.
        throw codedError(`${mdl} text output nahi deta.`, 'MODALITY', mdl);
      }
      if (kind === 'vision') throw codedError(`${mdl} photo nahi dekh sakta.`, 'VISION', mdl);
      if (kind === 'busy') throw codedError(`${mdl} abhi busy hai.`, 'BUSY', mdl);
      if (!looksRetired(err.message)) throw err;
      let lastErr = err;
      for (const alt of GEMINI_ALIASES) {
        if (alt === mdl) continue;
        try {
          const text = await geminiOnce({ key, mdl: alt, system, messages, temperature });
          return { text, model: alt, provider: 'gemini', ms: Date.now() - t0, retiredFrom: mdl, note: String(err.message).slice(0, 200) };
        } catch (e2) { lastErr = e2; }
      }
      throw lastErr;
    }
  }

  const baseUrl = (base || prov.base || '').replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Set a base URL.');
  const url = `${baseUrl}/chat/completions`;
  const body = {
    model: mdl,
    temperature,
    messages: [{ role: 'system', content: system }, ...messages.map((m) => {
      const imgs = m.images || [];
      if (!imgs.length) return { role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content };
      return {
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: [
          { type: 'text', text: String(m.content || 'Look at this photo and build what you see.') },
          ...imgs.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime || 'image/jpeg'};base64,${i.data}` } }))
        ]
      };
    })]
  };
  if (provider === 'openrouter' || provider === 'custom') body.response_format = { type: 'json_object' };
  const data = await post(url, body, { Authorization: `Bearer ${key}` });
  const choice = data.choices && data.choices[0];
  const text = choice && choice.message && choice.message.content;
  if (!text) throw new Error('Empty response from model');
  return { text, model: mdl, provider, ms: Date.now() - t0 };
}

// Pull the JSON object out of a model reply (handles code fences and stray prose).
export function extractJson(text) {
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  try {
    return JSON.parse(s);
  } catch (_) {}
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    const candidate = s.slice(start, end + 1);
    try {
      return JSON.parse(candidate);
    } catch (_) {}
  }
  throw new Error('The model reply was not valid JSON');
}
