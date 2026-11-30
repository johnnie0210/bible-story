// 이어지는 큰 이야기 : 성경 사건·인물·관계 탐색 (순수 JS, 서버 없음)
// 데이터 파일 여러 개(구약·신약)를 그대로 읽어 하나의 흐름으로 합치고, 진도·설정만 localStorage 에 저장한다
'use strict';

// ---------- 데이터 출처 (앞에서부터 이어 붙임) ----------
const SOURCES = [
  { key: 'ot', label: '구약', file: 'data/old-testament.json' },
  { key: 'nt', label: '신약', file: 'data/new-testament.json' }
];
const NT_GOSPEL_ERAS = ['birth', 'galilee', 'jerusalem'];
// 관계도 인물 범위
const FILTERS = [
  ['all', '전체', () => true],
  ['ot', '구약 인물', (p) => p.src === 'ot'],
  ['gospel', '복음서 인물', (p) => p.src === 'nt' && NT_GOSPEL_ERAS.includes(p.era)],
  ['acts', '사도행전 인물', (p) => p.src === 'nt' && !NT_GOSPEL_ERAS.includes(p.era)]
];

// ---------- 저장소 ----------
const KEY = 'big-story.';
const store = {
  get(k, d) { try { const v = localStorage.getItem(KEY + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
  del(k) { try { localStorage.removeItem(KEY + k); } catch { /* 저장 불가 환경 */ } }
};

// ---------- 합친 데이터 색인 ----------
// 파일마다 id가 겹칠 수 있어(예: joseph) 앱 안에서는 "출처:id" 키로 구분한다. 원본 객체는 바꾸지 않는다
const SRC = {}, ERA = {}, EV = {}, PE = {}, FIRST = {};
let ERAS = [], EVENTS = [], PEOPLE = [], RELS = [];
const DUP_NAMES = new Set();

function merge(loaded) {
  for (const { src, data } of loaded) {
    const k = (id) => `${src.key}:${id}`;
    SRC[src.key] = { ...src, counts: { eras: data.eras.length, events: data.events.length, people: data.people.length, rels: data.relationships.length } };
    for (const er of data.eras) { const o = { ...er, key: k(er.id), src: src.key }; ERAS.push(o); ERA[o.key] = o; }
    for (const e of [...data.events].sort((a, b) => a.date_order - b.date_order)) {
      const o = { ...e, key: k(e.id), src: src.key, eraKey: k(e.era), peopleKeys: e.people.map(k), seq: EVENTS.length + 1 };
      EVENTS.push(o); EV[o.key] = o;
    }
    for (const p of data.people) {
      const o = { ...p, key: k(p.id), src: src.key, eraKey: k(p.era), keyEventKeys: p.key_events.map(k) };
      PEOPLE.push(o); PE[o.key] = o;
    }
    for (const r of data.relationships) RELS.push({ ...r, src: src.key, fromKey: k(r.from), toKey: k(r.to), eventKey: k(r.event) });
  }
  const seen = new Set();
  for (const p of PEOPLE) { if (seen.has(p.name)) DUP_NAMES.add(p.name); seen.add(p.name); }
  for (const p of PEOPLE) {
    const seqs = EVENTS.filter((e) => e.peopleKeys.includes(p.key) || p.keyEventKeys.includes(e.key)).map((e) => e.seq);
    FIRST[p.key] = seqs.length ? Math.min(...seqs) : Infinity;
  }
}

// 예전 주소(#/event/pentecost)처럼 출처 없는 id도 하나로 정해지면 찾아 줌
function resolve(map, raw) {
  if (!raw) return null;
  if (map[raw]) return map[raw];
  const hits = Object.values(map).filter((o) => o.id === raw);
  return hits.length === 1 ? hits[0] : null;
}

// 관계 종류별 선 색·점선
const TYPE_STYLE = {
  '가족':      { color: '#d9480f', dash: '' },
  '부부':      { color: '#d6336c', dash: '' },
  '남매':      { color: '#9c36b5', dash: '' },
  '스승-제자':  { color: '#1c7ed6', dash: '' },
  '동역/협력':  { color: '#2f9e44', dash: '' },
  '갈등':      { color: '#e8a400', dash: '8 5' },
  '배신':      { color: '#868e96', dash: '3 4' },
  '박해':      { color: '#e03131', dash: '8 3 2 3' },
  '회복':      { color: '#0c8599', dash: '' }
};

// ---------- 진도·설정 ----------
const state = {
  lastRead: null,                          // 마지막으로 연 사건 키 (이어 읽기 카드)
  maxSeq: 0,                               // 합친 전체 순서에서 지금까지 읽은 가장 뒤의 번호 (스포일러 기준)
  spoiler: store.get('spoilerSafe', true)  // 진도까지만 보기
};

// 신약 단독 버전의 진도(maxOrder = 신약 date_order, lastRead = 신약 id)를 합친 순서로 옮김
function loadProgress() {
  let maxSeq = store.get('maxSeq', null);
  if (maxSeq === null) {
    maxSeq = 0;
    const old = store.get('maxOrder', 0);
    if (old > 0) { const e = EVENTS.find((x) => x.src === 'nt' && x.date_order === old); if (e) maxSeq = e.seq; }
    store.set('maxSeq', maxSeq);
    store.del('maxOrder');
  }
  state.maxSeq = Math.min(Math.max(Number(maxSeq) || 0, 0), EVENTS.length);
  const last = resolve(EV, store.get('lastRead', null));
  state.lastRead = last ? last.key : null;
  if (last) store.set('lastRead', last.key); else store.del('lastRead');
}

const frontier = () => (state.spoiler ? state.maxSeq : Infinity);
const evOpen = (e) => e.seq <= frontier();
const isNextUnread = (e) => state.spoiler && e.seq === state.maxSeq + 1;
const pOpen = (p) => FIRST[p.key] <= frontier();
const relOpen = (r) => evOpen(EV[r.eventKey]) && pOpen(PE[r.fromKey]) && pOpen(PE[r.toKey]);

function markRead(e) {
  state.lastRead = e.key;
  store.set('lastRead', e.key);
  if (e.seq > state.maxSeq) { state.maxSeq = e.seq; store.set('maxSeq', e.seq); }
}

// ---------- 공통 출력 ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $view = () => document.getElementById('view');
const MASK = '아직 읽지 않은 이야기';

// 같은 이름이 구약·신약에 모두 있으면 출처를 붙여 표시
const pname = (p) => (DUP_NAMES.has(p.name) ? `${p.name} (${SRC[p.src].label})` : p.name);
const srcTag = (o) => `<span class="badge src ${o.src}">${esc(SRC[o.src].label)}</span>`;
const tpBadge = (e) => (e.turning_point ? '<span class="badge tp">전환점</span>' : '');
// 관계 종류 화면 표시 이름 (데이터 값은 그대로 두고 표시만 바꿈)
const TYPE_LABEL = { '남매': '형제자매' };
const typeLabel = (t) => TYPE_LABEL[t] || t;
const typeBadge = (t) => `<span class="badge rel" style="--c:${TYPE_STYLE[t]?.color || '#888'}">${esc(typeLabel(t))}</span>`;
const refsHtml = (e) => e.refs.map((r) => `<span class="ref">${esc(r)}</span>`).join('');
const neighbor = (e, d) => EVENTS[e.seq - 1 + d] || null;

// 사건 한 줄 (열림 / 다음 읽을 사건 / 가림)
function evRow(e, { summary = false, current = false } = {}) {
  if (evOpen(e)) {
    return `<a class="ev-row${current ? ' current' : ''}" href="#/event/${esc(e.key)}"${current ? ' aria-current="page"' : ''}>
      <span class="ev-date">${esc(e.date)}</span>
      <span class="ev-main"><span class="ev-title">${esc(e.title)}</span>${tpBadge(e)}
      ${summary ? `<span class="ev-sum">${esc(e.summary)}</span>` : ''}</span></a>`;
  }
  if (isNextUnread(e)) {
    return `<a class="ev-row masked next" href="#/event/${esc(e.key)}">
      <span class="ev-date">${esc(e.date)}</span>
      <span class="ev-main"><span class="ev-title">다음 이야기 읽기 →</span><span class="ev-sum">${MASK}</span></span></a>`;
  }
  return `<div class="ev-row masked" aria-disabled="true"><span class="ev-date">${esc(e.date)}</span>
    <span class="ev-main"><span class="ev-title">${MASK}</span></span></div>`;
}

function personCard(p) {
  return `<a class="p-card" href="#/person/${esc(p.key)}">
    <span class="p-name">${esc(pname(p))}</span>
    <span class="p-role">${esc(p.role)}</span>
    <span class="p-line">${esc(p.turning_point)}</span></a>`;
}
const personChip = (p) => `<a class="chip" href="#/person/${esc(p.key)}"><b>${esc(pname(p))}</b> ${esc(p.role)}</a>`;

// ---------- 라우터 ----------
function route() {
  const [name, id] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  let tab = '';
  const ev = name === 'event' && resolve(EV, id), pe = name === 'person' && resolve(PE, id);
  if (ev) { markRead(ev); renderEvent(ev); }
  else if (pe) renderPerson(pe);
  else if (name === 'timeline') { tab = 'timeline'; const er = resolve(ERA, id); renderTimeline(er ? er.key : null); }
  else if (name === 'graph') { tab = 'graph'; renderGraph(); }
  else { tab = 'home'; renderHome(); }
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
}

function onRoute() {
  route();
  window.scrollTo(0, 0);
}

// ---------- 홈 ----------
function renderHome() {
  const last = state.lastRead && EV[state.lastRead];
  const card = last || EVENTS.find((e) => e.turning_point);
  const people = card.peopleKeys.slice(0, 3).map((k) => PE[k]);
  const next = last ? neighbor(last, 1) : null;
  const action = last
    ? (next ? `<a class="btn primary" href="#/event/${esc(next.key)}">이어 읽기 →</a>` : `<a class="btn primary" href="#/event/${esc(last.key)}">다시 보기</a>`)
    : `<a class="btn primary" href="#/event/${esc(card.key)}">읽기 시작 →</a>`;

  const tps = EVENTS.filter((e) => e.turning_point);
  const readTp = tps.filter((e) => e.seq <= state.maxSeq).length;
  let eraNo = 0;

  $view().innerHTML = `
    <h1 class="sr">이어지는 큰 이야기</h1>
    <section class="search">
      <label for="q" class="sr">인물 이름이나 사건 제목 검색</label>
      <input id="q" type="search" placeholder="인물 이름이나 사건 제목으로 검색" autocomplete="off">
      <div id="q-result" class="q-result" aria-live="polite"></div>
    </section>

    <section class="review" aria-labelledby="review-h">
      <p class="eyebrow" id="review-h">${last ? '30초 복습 · 마지막으로 읽은 사건' : '여기서 시작해요 · 첫 번째 전환점'}</p>
      <h2><a href="#/event/${esc(card.key)}">${esc(card.title)}</a></h2>
      <p class="meta">${esc(card.date)} · ${srcTag(card)} ${esc(ERA[card.eraKey].name)} ${tpBadge(card)}</p>
      <p class="clamp">${esc(card.summary)}</p>
      ${people.length ? `<div class="chips">${people.map(personChip).join('')}</div>` : ''}
      <div class="actions">${action}${last && next ? `<span class="hint">다음: ${evOpen(next) ? esc(next.title) : MASK}</span>` : ''}</div>
    </section>

    <section aria-labelledby="eras-h">
      <h2 class="sec" id="eras-h">${ERAS.length}개 시대 <small>${SOURCES.map((s) => `${s.label} ${SRC[s.key].counts.eras}`).join(' · ')}</small></h2>
      ${SOURCES.map((s) => `
        <h3 class="group-h ${s.key}">${esc(s.label)}</h3>
        <div class="eras">
          ${ERAS.filter((er) => er.src === s.key).map((er) => {
            const evs = EVENTS.filter((e) => e.eraKey === er.key);
            const read = evs.filter((e) => e.seq <= state.maxSeq).length;
            eraNo += 1;
            return `<a class="era-card" href="#/timeline/${esc(er.key)}">
              <span class="era-no">${eraNo}</span>
              <span class="era-name">${esc(er.name)}</span>
              <span class="era-range">${esc(er.range)}</span>
              <span class="era-sum">${esc(er.summary)}</span>
              <span class="era-foot"><span>사건 ${evs.length}개</span><span class="bar" aria-label="읽은 사건 ${read}개"><i style="width:${(read / evs.length) * 100}%"></i></span><span>${read}/${evs.length}</span></span>
            </a>`;
          }).join('')}
        </div>`).join('')}
    </section>

    <section aria-labelledby="tp-h">
      <h2 class="sec" id="tp-h">전환점 로그 <small>${tps.length}개 · 읽음 ${readTp}</small></h2>
      <p class="sec-desc">이 목록만 따라가도 창조부터 요한계시록까지 전체 줄거리가 이어집니다.</p>
      <ol class="tp-log">${tps.map((e, i) => `${i === 0 || tps[i - 1].src !== e.src ? `<li class="divider ${e.src}">${esc(SRC[e.src].label)}</li>` : ''}<li>${evRow(e, { summary: true })}</li>`).join('')}</ol>
    </section>

    <footer class="foot">
      <span>시대 ${ERAS.length} · 사건 ${EVENTS.length} · 인물 ${PEOPLE.length} · 관계 ${RELS.length}
        <small>(${SOURCES.map((s) => { const c = SRC[s.key].counts; return `${s.label} ${c.eras}·${c.events}·${c.people}·${c.rels}`; }).join(' / ')})</small></span>
      <button type="button" class="link" id="reset">진도 초기화</button>
    </footer>`;

  const q = document.getElementById('q');
  q.addEventListener('input', () => renderSearch(q.value));
  document.getElementById('reset').addEventListener('click', () => {
    if (!confirm('읽은 진도를 모두 지울까요?')) return;
    state.lastRead = null; state.maxSeq = 0;
    store.del('lastRead'); store.set('maxSeq', 0);
    renderHome();
  });
}

function renderSearch(raw) {
  const box = document.getElementById('q-result');
  const q = raw.trim().replace(/\s+/g, '');
  if (!q) { box.innerHTML = ''; return; }
  const hit = (s) => s.replace(/\s+/g, '').includes(q);
  const ps = PEOPLE.filter((p) => hit(p.name));
  const es = EVENTS.filter((e) => hit(e.title));
  const psOpen = ps.filter(pOpen), esOpen = es.filter(evOpen);
  const hidden = ps.length - psOpen.length + es.length - esOpen.length;
  box.innerHTML = (psOpen.length || esOpen.length)
    ? `${psOpen.length ? `<h3>인물</h3><div class="chips">${psOpen.map(personChip).join('')}</div>` : ''}
       ${esOpen.length ? `<h3>사건</h3><div class="list">${esOpen.map((e) => evRow(e)).join('')}</div>` : ''}
       ${hidden ? `<p class="muted">진도 밖 결과 ${hidden}건은 가렸습니다.</p>` : ''}`
    : `<p class="muted">${hidden ? `진도 밖 결과 ${hidden}건만 있습니다. "진도까지만 보기"를 끄면 볼 수 있습니다.` : '찾는 인물이나 사건이 없습니다.'}</p>`;
}

// ---------- 사건 상세 ----------
function renderEvent(e) {
  const prev = neighbor(e, -1), next = neighbor(e, 1);
  const people = e.peopleKeys.map((k) => PE[k]);
  const sameEra = EVENTS.filter((x) => x.eraKey === e.eraKey);
  const rels = RELS.filter((r) => r.eventKey === e.key && relOpen(r));
  const navBtn = (x, dir) => {
    if (!x) return `<span class="nav-btn empty"></span>`;
    const label = evOpen(x) ? esc(x.title) : (isNextUnread(x) ? '다음 이야기' : MASK);
    const cross = x.src !== e.src ? `${esc(SRC[x.src].label)} · ` : '';
    return `<a class="nav-btn ${dir}" href="#/event/${esc(x.key)}"><small>${dir === 'prev' ? '← 이전' : '다음 →'}</small><span>${cross}${label}</span></a>`;
  };
  const er = ERA[e.eraKey];

  $view().innerHTML = `
    <div class="crumb"><a href="#/">홈</a> › ${esc(SRC[e.src].label)} › <a href="#/timeline/${esc(er.key)}">${esc(er.name)}</a> › ${e.seq}/${EVENTS.length}</div>
    <div class="event-layout">
      <article class="event-main">
        <p class="meta">${esc(e.date)} ${srcTag(e)} ${tpBadge(e)}</p>
        <h1>${esc(e.title)}</h1>
        <div class="refs" aria-label="구절 참조">${refsHtml(e)}</div>
        <p class="summary">${esc(e.summary)}</p>
        ${rels.length ? `<h2 class="sec small">이 사건에서 드러난 관계</h2><ul class="rel-list">${rels.map((r) => `
          <li>${typeBadge(r.type)} <a href="#/person/${esc(r.fromKey)}">${esc(pname(PE[r.fromKey]))}</a> – <a href="#/person/${esc(r.toKey)}">${esc(pname(PE[r.toKey]))}</a><span class="note">${esc(r.note)}</span></li>`).join('')}</ul>` : ''}
        <nav class="ev-nav" aria-label="앞뒤 사건">${navBtn(prev, 'prev')}${navBtn(next, 'next')}</nav>
      </article>
      <aside class="event-side" aria-labelledby="side-h">
        <h2 class="sec small" id="side-h">등장인물 <small>${people.length}명</small></h2>
        ${people.length ? `<div class="p-cards">${people.map(personCard).join('')}</div>` : '<p class="muted">이 사건에 표시된 인물이 없습니다.</p>'}
      </aside>
    </div>
    <section class="same-era" aria-labelledby="same-h">
      <h2 class="sec" id="same-h">${esc(er.name)}의 다른 사건 <small>${sameEra.length}개</small></h2>
      <div class="list">${sameEra.map((x) => evRow(x, { current: x.key === e.key })).join('')}</div>
    </section>`;
}

// ---------- 인물 상세 ----------
function renderPerson(p) {
  if (!pOpen(p)) {
    $view().innerHTML = `<div class="crumb"><a href="#/">홈</a></div>
      <article class="masked-page"><h1>아직 등장하지 않은 인물</h1>
      <p class="muted">진도를 더 읽으면 이 인물을 만날 수 있습니다. "진도까지만 보기"를 끄면 바로 볼 수 있습니다.</p></article>`;
    return;
  }
  const keys = p.keyEventKeys.map((k) => EV[k]).sort((a, b) => a.seq - b.seq);
  const rels = RELS.filter((r) => r.fromKey === p.key || r.toKey === p.key);
  const relsOpen = rels.filter(relOpen);
  const era = ERA[p.eraKey];

  $view().innerHTML = `
    <div class="crumb"><a href="#/">홈</a> › ${esc(SRC[p.src].label)} › 인물</div>
    <article class="person">
      <p class="meta">${srcTag(p)} ${era ? esc(era.name) : ''}</p>
      <h1>${esc(p.name)}</h1>
      <p class="role">${esc(p.role)}</p>
      <p class="summary">${esc(p.summary)}</p>
      <div class="turn"><span class="eyebrow">전환점</span><p>${esc(p.turning_point)}</p></div>
    </article>
    <div class="two-col">
      <section aria-labelledby="key-h">
        <h2 class="sec" id="key-h">이 인물의 주요 사건 <small>${keys.length}개</small></h2>
        <ol class="list numbered">${keys.map((e) => `<li>${evRow(e)}</li>`).join('')}</ol>
      </section>
      <section aria-labelledby="rel-h">
        <h2 class="sec" id="rel-h">얽힌 사람들 <small>${relsOpen.length}명</small></h2>
        ${relsOpen.length ? `<ul class="rel-cards">${relsOpen.map((r) => {
          const other = PE[r.fromKey === p.key ? r.toKey : r.fromKey], ev = EV[r.eventKey];
          return `<li class="rel-card" style="--c:${TYPE_STYLE[r.type]?.color}">
            <div class="rel-top"><a class="rel-name" href="#/person/${esc(other.key)}">${esc(pname(other))}</a>${typeBadge(r.type)}</div>
            <a class="rel-ev" href="#/event/${esc(ev.key)}">${esc(ev.title)} <small>${esc(ev.date)}</small></a>
            <p class="note">${esc(r.note)}</p></li>`;
        }).join('')}</ul>` : `<p class="muted">${rels.length ? '아직 드러난 관계가 없습니다.' : '데이터에 이 인물의 관계가 없습니다.'}</p>`}
        ${rels.length > relsOpen.length ? `<p class="muted">아직 드러나지 않은 관계 ${rels.length - relsOpen.length}개</p>` : ''}
      </section>
    </div>`;
}

// ---------- 타임라인 ----------
let tlMode = 'cols';

function renderTimeline(eraKey) {
  if (!eraKey) return renderTimelineAll();
  const er = ERA[eraKey], idx = ERAS.indexOf(er);
  const evs = EVENTS.filter((e) => e.eraKey === eraKey);
  // 같은 연대(date)끼리 한 칸
  const groups = [];
  for (const e of evs) {
    const g = groups[groups.length - 1];
    if (g && g.date === e.date) g.events.push(e); else groups.push({ date: e.date, events: [e] });
  }
  const pe = ERAS[idx - 1], ne = ERAS[idx + 1];
  const stepLabel = (x) => (x.src !== er.src ? `${SRC[x.src].label} · ` : '') + x.name;

  $view().innerHTML = `
    <div class="tl-head">
      <a class="btn" href="#/timeline">− 전체 보기</a>
      <div class="tl-title"><p class="meta">${srcTag(er)} ${idx + 1}번째 시대 · ${esc(er.range)} · 사건 ${evs.length}개</p><h1>${esc(er.name)}</h1></div>
      <div class="tl-step">
        ${pe ? `<a class="btn" href="#/timeline/${esc(pe.key)}" aria-label="이전 시대">‹ ${esc(stepLabel(pe))}</a>` : ''}
        ${ne ? `<a class="btn" href="#/timeline/${esc(ne.key)}" aria-label="다음 시대">${esc(stepLabel(ne))} ›</a>` : ''}
      </div>
    </div>
    <p class="sec-desc">${esc(er.summary)}</p>
    <div class="seg" role="tablist" aria-label="보기 방식">
      <button type="button" role="tab" data-mode="cols" aria-selected="${tlMode === 'cols'}">연대별로 나란히</button>
      <button type="button" role="tab" data-mode="lanes" aria-selected="${tlMode === 'lanes'}">인물별 동시성</button>
    </div>
    <div id="tl-body">${tlMode === 'cols' ? tlColumns(groups) : tlLanes(groups, evs)}</div>`;

  $view().querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { tlMode = b.dataset.mode; renderTimeline(eraKey); }));
}

function tlCard(e) {
  if (evOpen(e)) {
    const names = e.peopleKeys.map((k) => pname(PE[k]));
    return `<a class="tl-card${e.turning_point ? ' tp' : ''}" href="#/event/${esc(e.key)}">
      <span class="tl-ord">#${e.seq}</span><span class="tl-t">${esc(e.title)}</span>
      ${names.length ? `<span class="tl-p">${esc(names.join(' · '))}</span>` : ''}</a>`;
  }
  if (isNextUnread(e)) return `<a class="tl-card masked next" href="#/event/${esc(e.key)}"><span class="tl-ord">#${e.seq}</span><span class="tl-t">다음 이야기 읽기 →</span></a>`;
  return `<div class="tl-card masked"><span class="tl-ord">#${e.seq}</span><span class="tl-t">${MASK}</span></div>`;
}

function tlColumns(groups) {
  return `<div class="tl-scroll"><div class="tl-cols">${groups.map((g) => `
    <div class="tl-col" style="--rows:${Math.min(g.events.length, 4)}">
      <div class="tl-col-h"><b>${esc(g.date)}</b>${g.events.length > 1 ? `<small>같은 시기 ${g.events.length}건</small>` : ''}</div>
      <div class="tl-col-body">${g.events.map(tlCard).join('')}</div>
    </div>`).join('')}</div></div>`;
}

// 행 = 인물, 열 = 연대 : 같은 시기에 누가 무엇을 했는지 비교
function tlLanes(groups, evs) {
  const open = evs.filter(evOpen);
  const count = {};
  for (const e of open) for (const k of e.peopleKeys) count[k] = (count[k] || 0) + 1;
  const rows = Object.keys(count).sort((a, b) => count[b] - count[a] || FIRST[a] - FIRST[b]);
  const noPeople = open.filter((e) => !e.peopleKeys.length);
  const hiddenN = evs.length - open.length;
  const cell = (list) => list.map((e) => `<a class="lane-chip${e.turning_point ? ' tp' : ''}" href="#/event/${esc(e.key)}" title="${esc(e.date)}">${esc(e.title)}</a>`).join('');
  if (!open.length) return `<p class="muted">이 시대는 아직 읽지 않았습니다.</p>${tlColumns(groups)}`;
  return `<div class="tl-scroll"><table class="lanes">
    <thead><tr><th scope="col">인물</th>${groups.map((g) => `<th scope="col">${esc(g.date)}</th>`).join('')}</tr></thead>
    <tbody>
      ${rows.map((k) => `<tr><th scope="row"><a href="#/person/${esc(k)}">${esc(pname(PE[k]))}</a></th>${groups.map((g) => `<td>${cell(g.events.filter((e) => evOpen(e) && e.peopleKeys.includes(k)))}</td>`).join('')}</tr>`).join('')}
      ${noPeople.length ? `<tr><th scope="row" class="muted">인물 표시 없음</th>${groups.map((g) => `<td>${cell(g.events.filter((e) => noPeople.includes(e)))}</td>`).join('')}</tr>` : ''}
    </tbody></table></div>
    ${hiddenN ? `<p class="muted">이 시대에서 아직 읽지 않은 사건 ${hiddenN}개는 표에서 뺐습니다.</p>` : ''}`;
}

function renderTimelineAll() {
  const first = EVENTS[0], last = EVENTS[EVENTS.length - 1];
  $view().innerHTML = `
    <div class="tl-head"><div class="tl-title"><p class="meta">사건 ${EVENTS.length}개 · ${SOURCES.map((s) => s.label).join(' → ')} 순서</p><h1>타임라인</h1></div></div>
    <p class="sec-desc">시대를 누르면 그 시대의 사건만 확대해서 봅니다. 눈금 하나가 사건 하나이고, 긴 눈금은 전환점입니다.
      ${evOpen(first) ? esc(first.title) : '처음'}부터 ${evOpen(last) ? esc(last.title) : '마지막'}까지 한 줄로 이어집니다.</p>
    <div class="tl-scroll"><div class="tl-band">
      ${SOURCES.map((s) => {
        const eras = ERAS.filter((er) => er.src === s.key);
        const n = EVENTS.filter((e) => e.src === s.key).length;
        return `<div class="tl-group ${s.key}" style="flex-grow:${n}">
          <div class="tl-group-h">${esc(s.label)} <small>시대 ${eras.length} · 사건 ${n}</small></div>
          <div class="tl-group-body">${eras.map((er) => {
            const evs = EVENTS.filter((e) => e.eraKey === er.key);
            return `<div class="tl-era" style="flex-grow:${evs.length}">
              <a class="tl-era-h" href="#/timeline/${esc(er.key)}" aria-label="${esc(er.name)} 확대"><b>${esc(er.name)}</b><small>${esc(er.range)}</small><small>사건 ${evs.length}개 · 확대 +</small></a>
              <div class="ticks">${evs.map((e) => evOpen(e)
                ? `<a class="tick${e.turning_point ? ' tp' : ''}${e.seq <= state.maxSeq ? ' read' : ''}" href="#/event/${esc(e.key)}" title="${esc(e.date + ' · ' + e.title)}"><span class="sr">${esc(e.title)}</span></a>`
                : `<span class="tick masked${e.turning_point ? ' tp' : ''}" title="${MASK}"></span>`).join('')}</div>
            </div>`;
          }).join('')}</div>
        </div>`;
      }).join('')}
    </div></div>
    <div class="tl-all-list">
      ${ERAS.map((er) => `<section><h2 class="sec small">${srcTag(er)} <a href="#/timeline/${esc(er.key)}">${esc(er.name)}</a></h2>
        <div class="list">${EVENTS.filter((e) => e.eraKey === er.key).map((e) => evRow(e)).join('')}</div></section>`).join('')}
    </div>`;
}

// ---------- 인물 관계도 ----------
const graph = { filter: 'all', hidden: new Set(), a: '', b: '', path: null, msg: '', groups: null };
const layoutCache = new Map();

function graphPeople() {
  const f = (FILTERS.find(([v]) => v === graph.filter) || FILTERS[0])[2];
  return PEOPLE.filter((p) => f(p) && pOpen(p));
}

// 힘 기반 배치 (같은 입력이면 항상 같은 결과). 인물이 많으면 화면 영역을 넓힘
function layout(ids, rels) {
  const key = ids.join(',') + '|' + rels.length;
  if (layoutCache.has(key)) return layoutCache.get(key);
  const n = ids.length, grow = Math.sqrt(Math.max(n, 38) / 38);
  const W = Math.round(1000 * grow), H = Math.round(720 * grow), at = new Map(ids.map((id, i) => [id, i]));
  const order = [...ids].sort((a, b) => FIRST[a] - FIRST[b]);
  const pos = ids.map((id) => {
    const a = (2 * Math.PI * order.indexOf(id)) / Math.max(n, 1);
    return { x: W / 2 + W * 0.33 * Math.cos(a), y: H / 2 + H * 0.36 * Math.sin(a) };
  });
  const edges = rels.map((r) => [at.get(r.fromKey), at.get(r.toKey)]);
  const k = Math.sqrt((W * H) / Math.max(n, 1)) * 0.55;
  let t = 60 * grow;
  for (let it = 0; it < 450; it++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y, d = Math.max(Math.hypot(dx, dy), 0.01), f = (k * k) / d;
      disp[i].x += (dx / d) * f; disp[i].y += (dy / d) * f; disp[j].x -= (dx / d) * f; disp[j].y -= (dy / d) * f;
    }
    for (const [i, j] of edges) {
      const dx = pos[i].x - pos[j].x, dy = pos[i].y - pos[j].y, d = Math.max(Math.hypot(dx, dy), 0.01), f = (d * d) / k;
      disp[i].x -= (dx / d) * f; disp[i].y -= (dy / d) * f; disp[j].x += (dx / d) * f; disp[j].y += (dy / d) * f;
    }
    for (let i = 0; i < n; i++) {
      disp[i].x += (W / 2 - pos[i].x) * 0.9; disp[i].y += (H / 2 - pos[i].y) * 0.9;
      const d = Math.max(Math.hypot(disp[i].x, disp[i].y), 0.01), m = Math.min(d, t);
      pos[i].x += (disp[i].x / d) * m; pos[i].y += (disp[i].y / d) * m;
    }
    t = Math.max(t * 0.985, 1);
  }
  // 화면 영역에 맞춤
  const pad = 60, xs = pos.map((p) => p.x), ys = pos.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sx = (W - 2 * pad) / Math.max(x1 - x0, 1), sy = (H - 2 * pad) / Math.max(y1 - y0, 1);
  const out = { W, H, pos: new Map(ids.map((id, i) => [id, { x: pad + (pos[i].x - x0) * sx, y: pad + (pos[i].y - y0) * sy }])) };
  layoutCache.set(key, out);
  return out;
}

// 열린 관계만 따라 너비 우선 탐색 : 경로(없으면 null)와 시작점에서 닿는 인물 집합
function explore(a, b) {
  const rels = RELS.filter(relOpen);
  const prev = new Map([[a, null]]), queue = [a];
  while (queue.length) {
    const x = queue.shift();
    if (x === b) break;
    for (const r of rels) {
      const y = r.fromKey === x ? r.toKey : r.toKey === x ? r.fromKey : null;
      if (y && !prev.has(y)) { prev.set(y, { x, r }); queue.push(y); }
    }
  }
  if (!prev.has(b)) return { path: null, reach: [...prev.keys()] };
  const steps = [];
  for (let c = b; prev.get(c); c = prev.get(c).x) steps.unshift({ from: prev.get(c).x, to: c, rel: prev.get(c).r });
  return { path: steps, reach: null };
}

function renderGraph() {
  const people = graphPeople();
  const ids = people.map((p) => p.key), idSet = new Set(ids);
  const relsAll = RELS.filter((r) => idSet.has(r.fromKey) && idSet.has(r.toKey) && relOpen(r));
  const L = layout(ids, relsAll);
  const rels = relsAll.filter((r) => !graph.hidden.has(r.type));
  const openPeople = PEOPLE.filter(pOpen).sort((x, y) => pname(x).localeCompare(pname(y), 'ko'));
  const hiddenP = PEOPLE.length - PEOPLE.filter(pOpen).length;
  const hiddenR = RELS.length - RELS.filter(relOpen).length;

  // 경로 강조
  const onPath = new Set(), onPathRel = new Set();
  if (graph.path) for (const s of graph.path) { onPath.add(s.from); onPath.add(s.to); onPathRel.add(s.rel); }
  const dimmed = graph.path && graph.path.length > 0;

  // 같은 두 사람 사이 여러 관계는 곡선으로 벌림
  const pairCount = {}, pairSeen = {};
  for (const r of rels) { const k = [r.fromKey, r.toKey].sort().join('~'); pairCount[k] = (pairCount[k] || 0) + 1; }
  const edgeSvg = rels.map((r) => {
    const a = L.pos.get(r.fromKey), b = L.pos.get(r.toKey), k = [r.fromKey, r.toKey].sort().join('~');
    const i = (pairSeen[k] = (pairSeen[k] || 0) + 1) - 1, off = (i - (pairCount[k] - 1) / 2) * 34;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y, d = Math.max(Math.hypot(dx, dy), 1);
    const cx = mx - (dy / d) * off, cy = my + (dx / d) * off, st = TYPE_STYLE[r.type];
    const cls = dimmed ? (onPathRel.has(r) ? ' hl' : ' dim') : '';
    return `<a href="#/event/${esc(r.eventKey)}" class="edge${cls}"><path d="M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}"
      stroke="${st.color}" stroke-dasharray="${st.dash}"><title>${esc(`${pname(PE[r.fromKey])} – ${pname(PE[r.toKey])} · ${typeLabel(r.type)} · ${EV[r.eventKey].title}\n${r.note}`)}</title></path></a>`;
  }).join('');
  const nodeSvg = people.map((p) => {
    const { x, y } = L.pos.get(p.key), deg = rels.filter((r) => r.fromKey === p.key || r.toKey === p.key).length;
    const rad = 9 + Math.min(deg, 10) * 1.4;
    const grp = p.src === 'ot' ? 'o' : NT_GOSPEL_ERAS.includes(p.era) ? 'g' : 'a';
    const cls = dimmed ? (onPath.has(p.key) ? ' hl' : ' dim') : '';
    return `<a href="#/person/${esc(p.key)}" class="node ${grp}${cls}"><title>${esc(pname(p) + ' · ' + p.role)}</title>
      <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad.toFixed(1)}"></circle>
      <text x="${x.toFixed(1)}" y="${(y + rad + 15).toFixed(1)}">${esc(pname(p))}</text></a>`;
  }).join('');

  const typeCount = (t) => relsAll.filter((r) => r.type === t).length;
  const opt = (sel) => `<option value="">선택</option>${openPeople.map((p) => `<option value="${esc(p.key)}"${sel === p.key ? ' selected' : ''}>${esc(pname(p))}</option>`).join('')}`;

  $view().innerHTML = `
    <div class="tl-head"><div class="tl-title"><p class="meta">인물 ${people.length}명 · 관계 ${rels.length}개 표시</p><h1>인물 관계도</h1></div></div>
    <div class="graph-bar">
      <div class="seg" role="group" aria-label="인물 범위">
        ${FILTERS.map(([v, l]) => `<button type="button" data-filter="${v}" aria-pressed="${graph.filter === v}">${l}</button>`).join('')}
      </div>
      <div class="legend" role="group" aria-label="관계 종류 (눌러서 숨기기)">
        ${Object.entries(TYPE_STYLE).map(([t, st]) => `<button type="button" class="lg" data-type="${esc(t)}" aria-pressed="${!graph.hidden.has(t)}">
          <svg width="26" height="10" aria-hidden="true"><line x1="1" y1="5" x2="25" y2="5" stroke="${st.color}" stroke-width="3" stroke-dasharray="${st.dash}"/></svg>${esc(typeLabel(t))} <small>${typeCount(t)}</small></button>`).join('')}
      </div>
      <p class="node-key"><span class="dot o"></span>구약 <span class="dot g"></span>복음서 <span class="dot a"></span>사도행전 · 구약과 신약 인물을 잇는 관계는 데이터에 없습니다.</p>
    </div>
    ${(hiddenP || hiddenR) && state.spoiler ? `<p class="muted">진도 밖이라 가린 인물 ${hiddenP}명 · 관계 ${hiddenR}개</p>` : ''}
    <div class="graph-wrap">
      ${people.length ? `<svg class="graph" viewBox="0 0 ${L.W} ${L.H}" style="min-width:${Math.round(L.W * 0.68)}px" role="img" aria-label="인물 관계도">${edgeSvg}${nodeSvg}</svg>` : '<p class="muted pad">아직 볼 수 있는 인물이 없습니다. 이야기를 먼저 읽어 보세요.</p>'}
    </div>
    <section class="path-box" aria-labelledby="path-h">
      <h2 class="sec small" id="path-h">연결 경로 추적</h2>
      <form id="path-form" class="path-form">
        <label>인물 A <select id="pa">${opt(graph.a)}</select></label>
        <button type="button" class="btn" id="swap" aria-label="A와 B 바꾸기">⇄</button>
        <label>인물 B <select id="pb">${opt(graph.b)}</select></label>
        <button type="submit" class="btn primary">경로 찾기</button>
        ${graph.path || graph.msg ? '<button type="button" class="btn" id="clear">지우기</button>' : ''}
      </form>
      <div id="path-out">${pathHtml()}</div>
    </section>`;

  const v = $view();
  v.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { graph.filter = b.dataset.filter; renderGraph(); }));
  v.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.type; graph.hidden.has(t) ? graph.hidden.delete(t) : graph.hidden.add(t); renderGraph();
  }));
  v.querySelector('#swap').addEventListener('click', () => {
    const pa = v.querySelector('#pa'), pb = v.querySelector('#pb'); [pa.value, pb.value] = [pb.value, pa.value];
  });
  v.querySelector('#clear')?.addEventListener('click', () => { graph.path = null; graph.msg = ''; graph.groups = null; renderGraph(); });
  v.querySelector('#path-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    graph.a = v.querySelector('#pa').value; graph.b = v.querySelector('#pb').value;
    findPath();
    renderGraph();
  });
}

function findPath() {
  graph.path = null; graph.msg = ''; graph.groups = null;
  if (!graph.a || !graph.b) { graph.msg = '인물 A와 B를 모두 골라 주세요.'; return; }
  if (graph.a === graph.b) { graph.msg = '서로 다른 두 인물을 골라 주세요.'; return; }
  const { path, reach } = explore(graph.a, graph.b);
  if (!path) {
    graph.msg = state.spoiler ? '지금까지 읽은 이야기 안에서는 두 사람을 잇는 관계가 없습니다.' : '데이터에 두 사람을 잇는 관계가 없습니다.';
    graph.groups = [reach, explore(graph.b, graph.a).reach];
    return;
  }
  graph.path = path;
  // 경로가 필터 밖 인물을 지나면 전체 보기로
  const ids = new Set(graphPeople().map((x) => x.key));
  if (path.some((s) => !ids.has(s.from) || !ids.has(s.to))) graph.filter = 'all';
  for (const s of path) graph.hidden.delete(s.rel.type);
}

function pathHtml() {
  const link = (k) => `<a href="#/person/${esc(k)}">${esc(pname(PE[k]))}</a>`;
  if (graph.msg) {
    const g = graph.groups;
    return `<p class="muted">${esc(graph.msg)}</p>${g ? `<ul class="reach">${g.map((list) => `<li><b>${link(list[0])}</b> — 관계로 이어진 사람 ${list.length - 1}명${list.length > 1 ? `: ${list.slice(1).map(link).join(', ')}` : ''}</li>`).join('')}</ul>` : ''}`;
  }
  if (!graph.path) return '<p class="muted">두 인물을 고르면 관계와 사건을 따라 가장 짧은 경로를 보여줍니다.</p>';
  const p = graph.path;
  const chip = (k) => `<a class="chip path-p" href="#/person/${esc(k)}"><b>${esc(pname(PE[k]))}</b></a>`;
  return `<p class="path-sum">${p.map((s, i) => (i === 0 ? esc(pname(PE[s.from])) + ' → ' : '') + esc(pname(PE[s.to]))).join(' → ')} <small>(${p.length}단계)</small></p>
    <div class="path">${chip(p[0].from)}${p.map((s) => {
      const ev = EV[s.rel.eventKey];
      return `<div class="path-step">${typeBadge(s.rel.type)} <a href="#/event/${esc(ev.key)}">${esc(ev.title)}</a> <small>${esc(ev.date)}</small><span class="note">${esc(s.rel.note)}</span></div>${chip(s.to)}`;
    }).join('')}</div>`;
}

// ---------- 시작 ----------
async function init() {
  const toggle = document.getElementById('spoiler-toggle');
  toggle.checked = state.spoiler;
  toggle.addEventListener('change', () => {
    state.spoiler = toggle.checked;
    store.set('spoilerSafe', state.spoiler);
    graph.path = null; graph.msg = ''; graph.groups = null;
    route();
  });
  try {
    const loaded = await Promise.all(SOURCES.map(async (src) => {
      const res = await fetch(src.file);
      if (!res.ok) throw new Error(`${src.file} ${res.status}`);
      return { src, data: await res.json() };
    }));
    merge(loaded);
  } catch (err) {
    $view().innerHTML = '<p class="muted pad">데이터를 불러오지 못했습니다. 로컬 서버로 열었는지 확인해 주세요.</p>';
    console.warn('data load failed', err);
    return;
  }
  loadProgress();
  window.addEventListener('hashchange', onRoute);
  route();
}

init();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((err) => console.warn('sw register failed', err)));
}
