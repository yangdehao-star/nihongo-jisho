// 日语词典 PWA 主逻辑（无依赖，纯静态）
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
  const STORE_KEY = 'nj-wrongbook-v1';
  const RECENT_KEY = 'nj-recent-v1';
  const TARGET_STREAK = 2;
  const BATCH_SIZE = 10;

  const state = {
    vocab: [],
    grammar: [],
    byId: {},
    level: '',
    grammarLevel: 'N5',
    book: loadJSON(STORE_KEY, []),
    quiz: null,
    deferredPrompt: null
  };

  // ---------- utils ----------
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function escapeHTML(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }
  function toHira(s) {
    return String(s || '').replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  }
  function furigana(s) {
    // "{漢字|かんじ}" -> <ruby>
    return escapeHTML(s).replace(/\{([^|{}]+)\|([^{}]+)\}/g, '<ruby>$1<rt>$2</rt></ruby>');
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add('hidden'), 1800);
  }
  function hasKana(q) { return /[\u3040-\u30ff]/.test(q); }

  // ---------- data ----------
  async function loadData() {
    const status = $('#dictStatus');
    status.textContent = '正在加载数据……';
    try {
      const [v, g] = await Promise.all([
        fetch('./data/vocab.json').then((r) => r.json()),
        fetch('./data/grammar.json').then((r) => r.json())
      ]);
      state.vocab = v;
      state.grammar = g;
      state.byId = {};
      v.forEach((x) => { state.byId[x.id] = x; });
      status.textContent = '词库 ' + v.length + ' 词（v3）';
      renderRecent();
      renderGrammar();
      renderBook();
    } catch (e) {
      status.textContent = '数据加载失败，请检查网络后重新打开。';
    }
  }

  // ---------- dictionary ----------
  function searchVocab(q) {
    q = q.trim();
    if (!q) return [];
    const hira = toHira(q);
    const lower = q.toLowerCase();
    const lv = state.level;
    const scored = [];
    for (const x of state.vocab) {
      if (lv && x.l !== lv) continue;
      let s = 0;
      const w = x.w || '', r = x.r || '', rm = x.rm || '', z = x.z || '';
      const variants = (x.o || []).concat(x.a || []);
      const vExact = variants.some((t) => t === q);
      const vStart = !vExact && variants.some((t) => t.startsWith(q));
      const vSub = !vExact && !vStart && variants.some((t) => t.indexOf(q) >= 0);
      if (w === q || r === hira || rm === lower) s = 100;
      else if (vExact) s = 95;
      else if (w.startsWith(q) || r.startsWith(hira) || rm.startsWith(lower)) s = 80;
      else if (vStart) s = 75;
      else if (z && (z === q)) s = 70;
      else if (z && z.indexOf(q) === 0) s = 60;
      else if (w.indexOf(q) === 0 && q.length > 1) s = 55;
      else if (w.indexOf(q) >= 0 || r.indexOf(hira) >= 0 || rm.indexOf(lower) >= 0) s = 40;
      else if (vSub) s = 38;
      else if (z && z.indexOf(q) >= 0) s = 30;
      else if ((x.pz || []).some((p) => p.indexOf(q) >= 0)) s = 20;
      if (s) scored.push([s, x]);
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].w.length - b[1].w.length || (a[1].l > b[1].l ? 1 : -1));
    return scored.slice(0, 80).map((p) => p[1]);
  }

  function renderVocab(list, container, emptyText) {
    const ul = container || $('#dictResults');
    ul.innerHTML = '';
    if (!list.length) {
      if (emptyText) {
        const li = document.createElement('li');
        li.className = 'empty';
        li.textContent = emptyText;
        ul.appendChild(li);
      }
      return;
    }
    list.forEach((x) => {
      const li = document.createElement('li');
      li.innerHTML =
        '<button class="item" type="button" data-id="' + escapeHTML(x.id) + '">' +
          '<div class="item-top"><span class="word">' + escapeHTML(x.w) + '</span>' +
          (x.r ? '<span class="reading">' + escapeHTML(x.r) + '</span>' : '') +
          '<span class="level">' + escapeHTML(x.l) + '</span></div>' +
          '<div class="meaning">' + escapeHTML(x.z || x.en || '') + (x.z ? '' : '（英文原义）') + '</div>' +
        '</button>';
      ul.appendChild(li);
    });
  }

  function renderRecent() {
    if ($('#dictInput').value.trim()) return;
    const recent = loadJSON(RECENT_KEY, []).map((id) => state.byId[id]).filter(Boolean);
    if (recent.length) renderVocab(recent, $('#dictResults'), '');
  }

  function remember(id) {
    let recent = loadJSON(RECENT_KEY, []).filter((x) => x !== id);
    recent.unshift(id);
    saveJSON(RECENT_KEY, recent.slice(0, 12));
  }

  function openWord(id) {
    const x = state.byId[id];
    if (!x) return;
    remember(id);
    const inBook = state.book.some((b) => b.id === id);
    const ex = Array.isArray(x.e) ? x.e : [];
    const html =
      '<div class="item-top"><span class="word">' + escapeHTML(x.w) + '</span>' +
        (x.r ? '<span class="reading">' + escapeHTML(x.r) + '</span>' : '') +
        '<span class="level">' + escapeHTML(x.l) + '</span></div>' +
      (x.rm ? '<div class="reading">' + escapeHTML(x.rm) + '</div>' : '') +
      (function () { const vs = (x.o || []).concat(x.a || []).filter((v) => v !== x.w); return vs.length ? '<div class="tags" style="margin-top:6px"><span class="tag">其他写法</span>' + vs.map((v) => '<span class="tag">' + escapeHTML(v) + '</span>').join('') + '</div>' : ''; })() +
      '<h4>中文释义</h4><div class="meaning">' + escapeHTML(x.z || '（暂无中文释义）') + '</div>' +
      ((x.pz && x.pz.length) ? '<div class="tags">' + x.pz.map((p) => '<span class="tag">' + escapeHTML(p) + '</span>').join('') + '</div>' : '') +
      (ex.length ? '<h4>例句</h4><div class="example">' + escapeHTML(ex[0]) + '<br>' + escapeHTML(ex[1] || '') + '</div>' : '') +
      (x.en ? '<details class="en"><summary>英文释义</summary><div>' + escapeHTML(x.en) + '</div></details>' : '') +
      '<div class="sheet-actions">' +
        '<button class="primary" id="addToBook" type="button"' + (inBook ? ' disabled' : '') + '>' + (inBook ? '已在错题本' : '加入错题本') + '</button>' +
        (inBook ? '<button class="ghost" id="removeFromBook" type="button">移出错题本</button>' : '') +
      '</div>';
    openSheet(html);
    const add = $('#addToBook');
    if (add) add.addEventListener('click', () => { addToBook(x); add.disabled = true; add.textContent = '已在错题本'; });
    const rm = $('#removeFromBook');
    if (rm) rm.addEventListener('click', () => { removeFromBook(x.id); closeSheet(); });
  }

  // ---------- grammar ----------
  function grammarItems() {
    const q = $('#grammarInput').value.trim();
    const hira = toHira(q);
    let list = state.grammar.filter((g) => g.l === state.grammarLevel);
    if (q) {
      list = state.grammar.filter((g) =>
        (g.p && g.p.indexOf(q) >= 0) || (g.p && toHira(g.p).indexOf(hira) >= 0) ||
        (g.rm && g.rm.indexOf(q.toLowerCase()) >= 0) || (g.m && g.m.indexOf(q) >= 0) ||
        (g.f && g.f.indexOf(q) >= 0));
    }
    return list;
  }

  function renderGrammar() {
    const ul = $('#grammarResults');
    const list = grammarItems();
    ul.innerHTML = '';
    if (!list.length) {
      ul.innerHTML = '<li class="empty">没有找到相关语法。</li>';
      return;
    }
    list.forEach((g) => {
      const li = document.createElement('li');
      li.innerHTML =
        '<button class="item" type="button" data-gid="' + escapeHTML(g.id) + '">' +
          '<div class="item-top"><span class="word">' + escapeHTML(g.p) + '</span>' +
          '<span class="level">' + escapeHTML(g.l) + '</span></div>' +
          '<div class="meaning">' + escapeHTML(g.m || '') + '</div>' +
        '</button>';
      ul.appendChild(li);
    });
  }

  function openGrammar(id) {
    const g = state.grammar.find((x) => x.id === id);
    if (!g) return;
    const ex = (g.ex || []).map((e) =>
      '<div class="grammar-ex"><div>' + furigana(e.j || '') + '</div><div class="zh">' + escapeHTML(e.z || '') + '</div></div>'
    ).join('');
    const html =
      '<div class="grammar-pattern">' + escapeHTML(g.p) + '</div>' +
      (g.rr ? '<div class="reading">' + escapeHTML(g.rr) + '</div>' : '') +
      '<h4>中文释义</h4><div class="meaning">' + escapeHTML(g.m || '') + '</div>' +
      (g.f ? '<h4>接续</h4><div class="meaning">' + escapeHTML(g.f) + '</div>' : '') +
      (g.n ? '<h4>说明</h4><div class="meaning">' + escapeHTML(g.n) + '</div>' : '') +
      (ex ? '<h4>例句</h4>' + ex : '') +
      '<p class="hint">中文由 AI 生成，仅供参考。</p>';
    openSheet(html);
  }

  // ---------- wrong book ----------
  function saveBook() {
    saveJSON(STORE_KEY, state.book);
    renderBook();
  }
  function addToBook(x) {
    if (state.book.some((b) => b.id === x.id)) return;
    state.book.push({ id: x.id, s: 0, t: Date.now() });
    saveBook();
    toast('已加入错题本');
  }
  function removeFromBook(id) {
    state.book = state.book.filter((b) => b.id !== id);
    saveBook();
    toast('已移出错题本');
  }

  function renderBook() {
    const ul = $('#bookList');
    const badge = $('#bookBadge');
    const items = state.book.map((b) => ({ b, x: state.byId[b.id] })).filter((p) => p.x);
    $('#bookSummary').textContent = items.length ? '共 ' + items.length + ' 个词' : '还是空的';
    $('#startTestBtn').disabled = !items.length;
    if (badge) {
      badge.textContent = String(items.length);
      badge.classList.toggle('hidden', !items.length);
    }
    ul.innerHTML = '';
    items.forEach(({ b, x }) => {
      const li = document.createElement('li');
      li.innerHTML =
        '<div class="book-item"><div class="grow">' +
          '<button class="item" type="button" data-id="' + escapeHTML(x.id) + '">' +
            '<span class="word">' + escapeHTML(x.w) + '</span> ' +
            '<span class="reading">' + escapeHTML(x.r || '') + '</span> ' +
            '<span class="level">' + escapeHTML(x.l) + '</span>' +
            '<div class="meaning">' + escapeHTML(x.z || x.en || '') + '</div>' +
          '</button>' +
          '<div class="streak">已连对 ' + b.s + ' / ' + TARGET_STREAK + '</div>' +
        '</div><button class="danger" type="button" data-remove="' + escapeHTML(x.id) + '">移出</button></div>';
      ul.appendChild(li);
    });
    if (!items.length) {
      ul.innerHTML = '<li class="empty">在查词页面点开一个词，再点“加入错题本”。</li>';
    }
  }

  // ---------- quiz ----------
  function startQuiz() {
    const pool = state.book.map((b) => ({ b, x: state.byId[b.id] })).filter((p) => p.x && p.x.z);
    if (!pool.length) { toast('错题本里还没有可以测试的词'); return; }
    const batch = shuffle(pool).slice(0, BATCH_SIZE).map((p) => ({ id: p.id = p.x.id, x: p.x }));
    state.quiz = { items: batch, idx: -1, results: {} };
    const area = $('#testArea');
    area.classList.remove('hidden');
    area.innerHTML =
      '<div class="test-progress">复习 ' + batch.length + ' 个词</div>' +
      '<ol class="test-review">' + batch.map((it) =>
        '<li><span class="word">' + escapeHTML(it.x.w) + '</span> <span class="reading">' + escapeHTML(it.x.r || '') + '</span>' +
        '<div class="meaning">' + escapeHTML(it.x.z) + '</div></li>').join('') + '</ol>' +
      '<div class="test-actions"><button class="primary" id="quizStart" type="button">复习好了，开始做题</button>' +
      '<button class="ghost" id="quizCancel" type="button">取消</button></div>';
    $('#quizStart').addEventListener('click', nextQuestion);
    $('#quizCancel').addEventListener('click', cancelQuiz);
    area.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cancelQuiz() {
    state.quiz = null;
    const area = $('#testArea');
    area.classList.add('hidden');
    area.innerHTML = '';
  }

  function makeOptions(x) {
    const sameLevel = state.vocab.filter((v) => v.l === x.l && v.id !== x.id && v.z && v.z !== x.z);
    const others = state.vocab.filter((v) => v.id !== x.id && v.z && v.z !== x.z && v.l !== x.l);
    const seen = {};
    const picks = [];
    shuffle(sameLevel).concat(shuffle(others)).forEach((v) => {
      if (picks.length >= 3) return;
      if (seen[v.z]) return;
      seen[v.z] = 1;
      picks.push(v.z);
    });
    return shuffle([x.z].concat(picks));
  }

  function nextQuestion() {
    const q = state.quiz;
    if (!q) return;
    q.idx++;
    if (q.idx >= q.items.length) { finishQuiz(); return; }
    const it = q.items[q.idx];
    const area = $('#testArea');
    const options = makeOptions(it.x);
    area.innerHTML =
      '<div class="test-progress">第 ' + (q.idx + 1) + ' / ' + q.items.length + ' 题</div>' +
      '<div class="test-question"><div class="word">' + escapeHTML(it.x.w) + '</div>' +
      '<div class="reading">' + escapeHTML(it.x.r || '') + '</div><div class="level">' + escapeHTML(it.x.l) + '</div></div>' +
      '<div class="options">' + options.map((o) =>
        '<button class="option" type="button" data-z="' + escapeHTML(o) + '">' + escapeHTML(o) + '</button>').join('') + '</div>' +
      '<div class="feedback" id="quizFeedback"></div>' +
      '<div class="test-actions"><button class="primary hidden" id="quizNext" type="button">下一题</button></div>';
    $$('.option', area).forEach((btn) => btn.addEventListener('click', () => answer(btn, it, options)));
    const next = $('#quizNext');
    next.addEventListener('click', nextQuestion);
  }

  function answer(btn, it, options) {
    const q = state.quiz;
    const correct = btn.textContent === it.x.z;
    const fb = $('#quizFeedback');
    $$('.option', $('#testArea')).forEach((b) => {
      b.disabled = true;
      if (b.textContent === it.x.z) b.classList.add('correct');
    });
    if (!correct) btn.classList.add('wrong');
    fb.textContent = correct ? '答对了' : '答错了，正确答案是：' + it.x.z;
    fb.className = 'feedback ' + (correct ? 'ok' : 'bad');
    const entry = state.book.find((b) => b.id === it.id);
    let removed = false;
    if (entry) {
      entry.s = correct ? entry.s + 1 : 0;
      if (entry.s >= TARGET_STREAK) {
        state.book = state.book.filter((b) => b.id !== it.id);
        removed = true;
      }
    }
    q.results[it.id] = { correct, removed, x: it.x };
    saveBook();
    const next = $('#quizNext');
    next.textContent = q.idx + 1 >= q.items.length ? '查看结果' : '下一题';
    next.classList.remove('hidden');
    next.focus();
  }

  function finishQuiz() {
    const q = state.quiz;
    const ids = q.items.map((it) => it.id);
    const out = ids.filter((id) => q.results[id] && q.results[id].removed);
    const stay = ids.filter((id) => !q.results[id] || !q.results[id].removed);
    const wrong = ids.filter((id) => q.results[id] && !q.results[id].correct);
    const area = $('#testArea');
    area.innerHTML =
      '<div class="test-progress">测试结果</div>' +
      '<ul class="summary">' +
        '<li>移出错题本：' + out.length + ' 个</li>' +
        '<li>继续保留：' + stay.length + ' 个（其中答错 ' + wrong.length + ' 个）</li>' +
      '</ul>' +
      (out.length ? '<h4>已移出</h4><ul class="summary">' + out.map((id) =>
        '<li>' + escapeHTML(q.results[id].x.w) + ' ' + escapeHTML(q.results[id].x.z) + '</li>').join('') + '</ul>' : '') +
      (wrong.length ? '<h4>答错的词</h4><ul class="summary">' + wrong.map((id) =>
        '<li>' + escapeHTML(q.results[id].x.w) + ' ' + escapeHTML(q.results[id].x.z) + '</li>').join('') + '</ul>' : '') +
      '<div class="test-actions"><button class="primary" id="quizAgain" type="button">再测一次</button>' +
      '<button class="ghost" id="quizDone" type="button">完成</button></div>';
    $('#quizAgain').addEventListener('click', startQuiz);
    $('#quizDone').addEventListener('click', cancelQuiz);
    state.quiz = null;
    renderBook();
  }

  // ---------- sheet ----------
  function openSheet(html) {
    $('#sheetBody').innerHTML = html;
    $('#sheet').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    $('#sheetClose').focus();
  }
  function closeSheet() {
    $('#sheet').classList.add('hidden');
    document.body.style.overflow = '';
  }

  // ---------- navigation ----------
  const TITLES = { dict: '查单词', grammar: '查语法', book: '错题本', about: '关于' };
  function showView(name) {
    $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'view-' + name));
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
    $('#pageTitle').textContent = TITLES[name] || '';
    window.scrollTo(0, 0);
  }

  // ---------- events ----------
  function bind() {
    $$('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));

    $('#dictForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('#dictInput').value;
      if (!q.trim()) { renderRecent(); return; }
      const list = searchVocab(q);
      renderVocab(list, $('#dictResults'), '没有找到相关单词。');
      $('#dictStatus').textContent = list.length ? '找到 ' + list.length + ' 个结果' : '';
    });
    $('#dictInput').addEventListener('input', () => {
      const q = $('#dictInput').value.trim();
      if (!q) { $('#dictStatus').textContent = ''; renderRecent(); return; }
      if (q.length >= 2 || hasKana(q)) {
        const list = searchVocab(q);
        renderVocab(list, $('#dictResults'), '');
        $('#dictStatus').textContent = list.length ? '找到 ' + list.length + ' 个结果' : '没有找到相关单词。';
      }
    });
    $('#dictInput').addEventListener('search', () => {
      if (!$('#dictInput').value.trim()) renderRecent();
    });

    $('#levelChips').addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      state.level = b.dataset.level;
      $$('#levelChips .chip').forEach((c) => c.classList.toggle('active', c === b));
      const q = $('#dictInput').value.trim();
      if (q) renderVocab(searchVocab(q), $('#dictResults'), '没有找到相关单词。');
    });

    $('#grammarForm').addEventListener('submit', (e) => { e.preventDefault(); renderGrammar(); });
    $('#grammarInput').addEventListener('input', renderGrammar);
    $('#grammarTabs').addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      state.grammarLevel = b.dataset.level;
      $$('#grammarTabs .chip').forEach((c) => c.classList.toggle('active', c === b));
      renderGrammar();
    });

    $('#view').addEventListener('click', (e) => {
      const item = e.target.closest('[data-id]');
      if (item) { openWord(item.dataset.id); return; }
      const g = e.target.closest('[data-gid]');
      if (g) { openGrammar(g.dataset.gid); return; }
      const rm = e.target.closest('[data-remove]');
      if (rm) { removeFromBook(rm.dataset.remove); }
    });

    $('#startTestBtn').addEventListener('click', startQuiz);
    $('#sheetClose').addEventListener('click', closeSheet);
    $('#sheetBackdrop').addEventListener('click', closeSheet);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredPrompt = e;
      $('#installBtn').classList.remove('hidden');
    });
    $('#installBtn').addEventListener('click', async () => {
      if (!state.deferredPrompt) return;
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
      $('#installBtn').classList.add('hidden');
    });
  }

  bind();
  loadData();
  // Exposed for automated checks (harmless in production).
  window.__nj = { searchVocab, makeOptions, state, TARGET_STREAK, openWord };
})();
