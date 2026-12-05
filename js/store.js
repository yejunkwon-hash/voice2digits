'use strict';
/* 자료 저장소. Supabase 키가 있으면 Supabase, 없으면 같은 주소의 Node 서버를 쓴다. */
/* 이름 가리기 — 서버에 보내기 전에 여기서 가린다. 진짜 이름은 브라우저를 벗어나지 않는다.
   한 글자: 그대로 · 두 글자: 앞 글자만 · 세 글자 이상: 앞뒤 한 글자씩         */
function maskName(v) {
  const a = [...String(v || '').trim()];
  if (!a.length) return '';
  if (a.length === 1) return a[0];
  if (a.length === 2) return a[0] + '*';
  return a[0] + '*'.repeat(a.length - 2) + a[a.length - 1];
}
const Store = (() => {
  const URL = (window.SUPABASE_URL || '').replace(/\/+$/, '');
  const KEY = window.SUPABASE_KEY || '';
  const useSb = !!(URL && KEY);
  const REST = URL + '/rest/v1/datasets';
  const BOX  = URL + '/rest/v1/boxes';
  // 예전 anon 키(eyJ… 형태의 JWT)만 Authorization 에 싣는다.
  // 새 publishable 키(sb_publishable_…)는 apikey 헤더만 받고, Bearer 로 보내면 거부당한다.
  const H = { apikey: KEY, 'Content-Type': 'application/json' };
  if (/^eyJ/.test(KEY)) H.Authorization = 'Bearer ' + KEY;

  async function jget(u, o) {
    const r = await fetch(u, o);
    const t = await r.text();
    let d = null; try { d = t ? JSON.parse(t) : null; } catch {}
    if (!r.ok) throw new Error((d && (d.message || d.error)) || `HTTP ${r.status}`);
    return d;
  }

  /* 목록: id, no, name, createdAt, count, perDigit */
  async function list() {
    if (!useSb) return jget('/api/datasets');
    const rows = await jget(`${REST}?select=id,no,name,created_at,box_id,samples&order=no.asc`, { headers: H });
    return rows.map(r => ({
      id: r.id, no: r.no, name: r.name || '', createdAt: r.created_at, boxId: r.box_id || null,
      count: r.samples.length,
      perDigit: r.samples.reduce((a, s) => (a[s.digit] = (a[s.digit] || 0) + 1, a), {})
    }));
  }

  /* 저장. { no, count } 를 돌려준다 */
  async function save(name, samples, boxId) {
    if (!useSb) return jget('/api/datasets', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: maskName(name), samples, boxId })
    });
    const d = await jget(REST, {
      method: 'POST', headers: { ...H, Prefer: 'return=representation' },
      body: JSON.stringify([{ name: maskName(name).slice(0, 40), box_id: boxId || null, samples }])
    });
    const row = Array.isArray(d) ? d[0] : d;
    return { no: row.no, count: samples.length };
  }

  /* 고른 자료들의 표본을 한 줄로 편다. 차원이 다른 옛 자료는 거른다 */
  async function samples(ids, dim) {
    if (!useSb) {
      const d = await jget('/api/samples?ids=' + ids.join(','));
      return d.samples;
    }
    if (!ids.length) return [];
    const q = `${REST}?select=no,samples&id=in.(${ids.map(encodeURIComponent).join(',')})`;
    const rows = await jget(q, { headers: H });
    const out = [];
    for (const r of rows) for (const s of r.samples)
      if (Array.isArray(s.v) && s.v.length === dim) out.push({ digit: s.digit, v: s.v, from: r.no });
    return out;
  }

  async function remove(id) {
    if (!useSb) return jget('/api/datasets/' + encodeURIComponent(id), { method: 'DELETE' });
    await jget(`${REST}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers: H });
    return { ok: true };
  }
  /* ---------- 모음(녹음 파일) ---------- */
  async function boxes() {
    if (!useSb) return jget('/api/boxes');
    const r = await jget(`${BOX}?select=*&order=created_at.asc`, { headers: H });
    return r.map(x => ({ id: x.id, name: x.name, createdAt: x.created_at, active: !!x.active }));
  }
  async function boxAdd(name) {
    name = String(name || '').trim().slice(0, 30);
    if (!name) throw new Error('이름이 필요합니다');
    if (!useSb) return jget('/api/boxes', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    const had = (await boxes()).length;
    const d = await jget(BOX, { method: 'POST', headers: { ...H, Prefer: 'return=representation' },
      body: JSON.stringify([{ name, active: had === 0 }]) });
    return Array.isArray(d) ? d[0] : d;
  }
  async function boxActivate(id) {
    if (!useSb) return jget('/api/boxes/' + encodeURIComponent(id), { method: 'PATCH' });
    await jget(`${BOX}?active=eq.true`, { method: 'PATCH', headers: H, body: JSON.stringify({ active: false }) });
    await jget(`${BOX}?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: H, body: JSON.stringify({ active: true }) });
    return { ok: true };
  }
  async function boxRemove(id) {
    if (!useSb) return jget('/api/boxes/' + encodeURIComponent(id), { method: 'DELETE' });
    await jget(`${BOX}?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers: H });
    const rest = await boxes();
    if (rest.length && !rest.some(b => b.active)) await boxActivate(rest[0].id);
    return { ok: true };
  }
  const where = () => useSb ? 'Supabase' : '이 서버';
  return { list, save, samples, remove, boxes, boxAdd, boxActivate, boxRemove, useSb, where };
})();
