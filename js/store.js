'use strict';
/* 자료 저장소. Supabase 키가 있으면 Supabase, 없으면 같은 주소의 Node 서버를 쓴다. */
const Store = (() => {
  const URL = (window.SUPABASE_URL || '').replace(/\/+$/, '');
  const KEY = window.SUPABASE_KEY || '';
  const useSb = !!(URL && KEY);
  const REST = URL + '/rest/v1/datasets';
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
    const rows = await jget(`${REST}?select=id,no,name,created_at,samples&order=no.asc`, { headers: H });
    return rows.map(r => ({
      id: r.id, no: r.no, name: r.name || '', createdAt: r.created_at,
      count: r.samples.length,
      perDigit: r.samples.reduce((a, s) => (a[s.digit] = (a[s.digit] || 0) + 1, a), {})
    }));
  }

  /* 저장. { no, count } 를 돌려준다 */
  async function save(name, samples) {
    if (!useSb) return jget('/api/datasets', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, samples })
    });
    const d = await jget(REST, {
      method: 'POST', headers: { ...H, Prefer: 'return=representation' },
      body: JSON.stringify([{ name: String(name || '').slice(0, 40), samples }])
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

  const where = () => useSb ? 'Supabase' : '이 서버';
  return { list, save, samples, useSb, where };
})();
