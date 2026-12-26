'use strict';
// Minhas listas: a mesma conta e as mesmas funções do app (get_sources / save_sources).
// A chave publicável pode ficar aqui: sozinha não lê nada, o banco confere o login.
const API = 'https://qvpvdbobogfmhsuddted.supabase.co';
const CHAVE = 'sb_publishable_oC-nBp7AMF5b2YA-KuA6Cw_2em6u6Ec';
const GUARDA = 'telao_conta';

const $ = (id) => document.getElementById(id);
const TELAS = ['carregando', 'email', 'codigo', 'listas', 'form'];
let email = '';
let listas = [];
let editando = null; // id da lista aberta no formulário

class Aviso extends Error {}
class SemConta extends Error {}

function tela(nome) {
  for (const t of TELAS) $('t-' + t).hidden = t !== nome;
  if (nome !== 'form') for (const c of ['url', 'usuario', 'senha', 'nome']) $(c).value = '';
  if (nome === 'email') { listas = []; $('listas').replaceChildren(); } // saiu: não deixa nada na página
  scrollTo(0, 0);
}
function msg(texto, tipo = 'erro') {
  const m = $('msg');
  m.hidden = !texto;
  m.textContent = texto || '';
  m.className = 'msg ' + tipo;
  if (texto) m.scrollIntoView({ block: 'nearest' });
}

// ── Sessão: fica guardada no navegador, pra não pedir código toda vez ──────
function sessao() {
  try { return JSON.parse(localStorage.getItem(GUARDA)); } catch { return null; }
}
function guardar(s) {
  const antes = sessao();
  localStorage.setItem(GUARDA, JSON.stringify({
    access: s.access_token,
    refresh: s.refresh_token || antes?.refresh,
    vence: Date.now() + (Number(s.expires_in) || 3600) * 1000,
    email: (s.user?.email || antes?.email || email).toLowerCase(),
  }));
}
function esquecer() { localStorage.removeItem(GUARDA); }

async function chamar(caminho, corpo, token) {
  const h = { apikey: CHAVE, 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  let r;
  try {
    r = await fetch(API + caminho, { method: 'POST', headers: h, body: JSON.stringify(corpo), signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Aviso('Não consegui falar com o servidor. Confira a internet e tente de novo.');
  }
  let j = null;
  try { j = await r.json(); } catch { /* resposta vazia */ }
  return { ok: r.ok, status: r.status, j };
}

async function renovar(forcar) {
  const s = sessao();
  if (!s?.refresh) throw new SemConta();
  if (!forcar && s.access && s.vence > Date.now() + 120000) return s.access;
  const r = await chamar('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh });
  if (r.status === 429 || r.status >= 500) throw new Aviso('O servidor está ocupado. Tente de novo em instantes.');
  if (!r.ok) { esquecer(); throw new SemConta(); }
  guardar(r.j);
  return r.j.access_token;
}
// Duas abas abertas: uma renova por vez, senão uma derruba a sessão da outra.
const token = (forcar = false) =>
  navigator.locks ? navigator.locks.request('telao-conta', () => renovar(forcar)) : renovar(forcar);

async function rpc(nome, args = {}) {
  let r = await chamar('/rest/v1/rpc/' + nome, args, await token());
  if (r.status === 401) r = await chamar('/rest/v1/rpc/' + nome, args, await token(true));
  if (r.status === 401) { esquecer(); throw new SemConta(); }
  if (!r.ok) throw new Aviso('O servidor não aceitou agora (' + r.status + '). Tente de novo em instantes.');
  return r.j || {};
}

function erroLogin(r, padrao) {
  const cod = String(r.j?.error_code || r.j?.code || '');
  if (r.status === 429 || cod.includes('rate_limit')) return 'Muitos pedidos de código. Espere um minuto e tente de novo.';
  if (cod === 'otp_expired') return 'Código inválido ou vencido. Confira os números ou peça outro.';
  if (cod === 'email_address_invalid' || cod === 'validation_failed') return 'Esse e-mail não é válido.';
  return padrao;
}

/** Roda uma ação com o botão travado e mostra o erro pronto pra ler. */
async function ocupado(botao, texto, acao) {
  if (botao?.disabled) return;
  const antes = botao?.textContent;
  if (botao) { botao.disabled = true; botao.textContent = texto; }
  msg('');
  try {
    await acao();
  } catch (e) {
    if (e instanceof SemConta) {
      tela('email');
      msg('A sua sessão terminou. Entre de novo com o seu e-mail.');
    } else {
      msg(e instanceof Aviso ? e.message : 'Algo deu errado. Atualize a página e tente de novo.');
    }
  } finally {
    if (botao) { botao.disabled = false; botao.textContent = antes; }
  }
}

// ── Entrar ─────────────────────────────────────────────────────────────────
let esperaTimer;
function espera(s) {
  clearInterval(esperaTimer);
  const b = $('reenviar');
  const pinta = () => {
    b.disabled = s > 0;
    b.textContent = s > 0 ? 'Reenviar em ' + s + 's' : 'Reenviar código';
    if (s-- <= 0) clearInterval(esperaTimer);
  };
  pinta();
  esperaTimer = setInterval(pinta, 1000);
}
async function pedirCodigo() {
  const r = await chamar('/auth/v1/otp', { email, create_user: true });
  if (!r.ok) throw new Aviso(erroLogin(r, 'Não consegui enviar o código. Tente de novo.'));
}
$('f-email').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('email').value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return msg('Digite um e-mail válido.');
  email = v;
  ocupado(e.submitter || $('f-email').querySelector('.btn'), 'Enviando...', async () => {
    await pedirCodigo();
    $('email-destino').textContent = email;
    $('codigo').value = '';
    tela('codigo');
    espera(60);
    $('codigo').focus();
  });
});
$('reenviar').addEventListener('click', () => ocupado(null, '', async () => {
  await pedirCodigo();
  espera(60);
  msg('Mandamos outro código.', 'ok');
}));
$('trocar-email').addEventListener('click', () => { msg(''); tela('email'); $('email').focus(); });
$('f-codigo').addEventListener('submit', (e) => {
  e.preventDefault();
  const cod = $('codigo').value.replace(/\D/g, '');
  if (cod.length < 6) return msg('Digite os 6 números do código.');
  ocupado($('f-codigo').querySelector('.btn'), 'Entrando...', async () => {
    const r = await chamar('/auth/v1/verify', { type: 'email', email, token: cod });
    if (!r.ok || !r.j?.access_token) throw new Aviso(erroLogin(r, 'Código inválido ou vencido. Confira os números ou peça outro.'));
    esquecer();
    guardar(r.j);
    await abrir();
  });
});
$('sair').addEventListener('click', () => ocupado($('sair'), 'Saindo...', async () => {
  // Só este navegador: a TV e o celular continuam conectados.
  try { await chamar('/auth/v1/logout?scope=local', {}, await token()); } catch { /* sai mesmo sem internet */ }
  esquecer();
  $('email').value = '';
  tela('email');
}));

// ── Listas ─────────────────────────────────────────────────────────────────
async function buscar() {
  const r = await rpc('get_sources');
  // Resposta estranha não pode virar "lista vazia": salvar por cima apagaria tudo.
  if (!Array.isArray(r.data)) throw new Aviso('Não consegui ler as suas listas. Tente de novo em instantes.');
  return r.data;
}
async function abrir() {
  listas = await buscar();
  mostrar();
}
/** Lê a versão mais nova da conta, muda só o que precisa e grava. */
async function mudar(acao) {
  const novas = acao(await buscar());
  await rpc('save_sources', { p_data: novas });
  listas = novas;
  mostrar();
}
const servidor = (u) => { try { return new URL(u).host; } catch { return ''; } };

function el(tag, classe, texto) {
  const n = document.createElement(tag);
  if (classe) n.className = classe;
  if (texto != null) n.textContent = texto;
  return n;
}
function mostrar() {
  $('email-conta').textContent = sessao()?.email || email;
  $('vazio').hidden = listas.length > 0;
  $('nova').textContent = listas.length ? 'Adicionar outra lista' : 'Adicionar lista';
  $('listas').replaceChildren(...listas.map((l) => {
    const c = el('article', 'lista');
    const x = l.type === 'xtream';
    const info = el('div', 'lista-info');
    info.append(el('span', 'selo', x ? 'Xtream' : 'M3U'), el('h2', '', l.name || 'Lista'),
      el('p', '', [x ? l.username : '', servidor(l.url)].filter(Boolean).join(' · ')));
    const botoes = el('div', 'lista-botoes');
    const ed = el('button', 'link', 'Editar');
    const rm = el('button', 'link perigo', 'Remover');
    ed.type = rm.type = 'button';
    ed.setAttribute('aria-label', 'Editar ' + l.name);
    rm.setAttribute('aria-label', 'Remover ' + l.name);
    ed.onclick = () => formulario(l);
    rm.onclick = () => {
      const sim = el('button', 'link perigo', 'Sim, remover');
      const nao = el('button', 'link', 'Não');
      sim.type = nao.type = 'button';
      nao.onclick = mostrar;
      sim.onclick = () => ocupado(sim, 'Removendo...', async () => {
        await mudar((d) => d.filter((o) => o.id !== l.id));
        // Favoritos e progresso dela na conta, como o app faz.
        rpc('sync_library', { p_source: l.id, p_changes: { delete: true }, p_since: null }).catch(() => {});
        msg('Lista removida da conta.', 'ok');
      });
      botoes.replaceChildren(el('span', '', 'Apaga também favoritos e progresso.'), sim, nao);
      nao.focus();
    };
    botoes.append(ed, rm);
    c.append(info, botoes);
    return c;
  }));
  tela('listas');
}

// ── Formulário ─────────────────────────────────────────────────────────────
/** "host:porta", "http://host:porta/" ou link completo → "http://host:porta" (igual ao app). */
function endereco(u) {
  u = u.trim();
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  try {
    const x = new URL(u);
    return x.hostname ? x.protocol + '//' + x.host : null;
  } catch { return null; }
}
/** Link get.php?username=...&password=... → servidor, usuário e senha. */
function separar(link) {
  try {
    const x = new URL(/^https?:\/\//i.test(link.trim()) ? link.trim() : 'http://' + link.trim());
    const u = x.searchParams.get('username');
    const p = x.searchParams.get('password');
    return u && p != null ? { base: x.protocol + '//' + x.host, u, p } : null;
  } catch { return null; }
}
function tipo(x) {
  $('tipo-x').checked = x;
  $('tipo-m').checked = !x;
  $('so-xtream').hidden = !x;
  $('dica-url').hidden = !x;
  $('rotulo-url').textContent = x ? 'Servidor' : 'Link da lista M3U';
  $('url').placeholder = x ? 'http://servidor.com:8080' : 'http://site.com/lista.m3u';
}
function verSenha(v) {
  $('senha').type = v ? 'text' : 'password';
  $('ver-senha').textContent = v ? 'Esconder' : 'Mostrar';
  $('ver-senha').setAttribute('aria-pressed', v);
}
function formulario(l) {
  editando = l?.id ?? null;
  $('form-sobre').textContent = l ? 'Editar lista' : 'Nova lista';
  $('form-titulo').textContent = l ? l.name : 'Adicionar lista';
  $('url').value = l?.url || '';
  $('usuario').value = l?.username || '';
  $('senha').value = l?.password || '';
  $('nome').value = l?.name || '';
  tipo(l ? l.type === 'xtream' : true);
  verSenha(false);
  msg('');
  tela('form');
  $('url').focus();
}
function separarNoCampo() {
  if (!$('tipo-x').checked) return;
  const s = separar($('url').value);
  if (!s) return;
  $('url').value = s.base;
  $('usuario').value = s.u;
  $('senha').value = s.p;
}
$('url').addEventListener('paste', () => setTimeout(separarNoCampo));
$('url').addEventListener('change', separarNoCampo);
$('tipo-x').addEventListener('change', () => { tipo(true); separarNoCampo(); });
$('tipo-m').addEventListener('change', () => tipo(false));
$('ver-senha').addEventListener('click', () => verSenha($('senha').type === 'password'));
$('nova').addEventListener('click', () => formulario(null));
$('cancelar').addEventListener('click', () => { msg(''); mostrar(); });

$('f-lista').addEventListener('submit', (e) => {
  e.preventDefault();
  separarNoCampo();
  const x = $('tipo-x').checked;
  const bruto = $('url').value.trim();
  const base = endereco(bruto);
  if (!bruto || !base) return msg(x ? 'Confira o endereço do servidor.' : 'Confira o link da lista.');
  const u = $('usuario').value.trim();
  const p = $('senha').value;
  if (x && (!u || !p)) return msg('Preencha o usuário e a senha da lista.');
  const item = {
    id: editando || String(Date.now() * 1000 + Math.floor(Math.random() * 1000)),
    name: $('nome').value.trim() || (x ? new URL(base).hostname : 'Lista M3U'),
    type: x ? 'xtream' : 'm3u',
    url: x ? base : (/^https?:\/\//i.test(bruto) ? bruto : 'http://' + bruto),
    username: x ? u : '',
    password: x ? p : '',
  };
  ocupado($('salvar'), 'Salvando...', async () => {
    const igual = (o) => o.id !== item.id && o.type === item.type && o.url === item.url && (o.username || '') === item.username;
    await mudar((d) => {
      if (d.some(igual)) throw new Aviso('Essa lista já está na sua conta.');
      if (!d.some((o) => o.id === item.id)) {
        if (d.length >= 50) throw new Aviso('A conta já tem 50 listas. Remova uma para adicionar outra.');
        return [...d, item];
      }
      return d.map((o) => (o.id === item.id ? { ...o, ...item } : o));
    });
    msg('Lista salva! Abra o Telão com este mesmo e-mail e ela aparece sozinha. Se ele já estiver aberto, feche e abra de novo.', 'ok');
  });
});

// ── Começo ─────────────────────────────────────────────────────────────────
if (sessao()?.refresh) {
  ocupado(null, '', abrir).then(() => {
    // Sem internet: não fica preso em "Abrindo".
    if (!$('t-carregando').hidden) {
      const b = el('button', 'btn', 'Tentar de novo');
      b.onclick = () => location.reload();
      $('t-carregando').replaceChildren(b);
    }
  });
} else {
  tela('email');
}
