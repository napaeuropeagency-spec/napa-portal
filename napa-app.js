/* NAPA Portal — app layer.
   Makes the portal run as an installed phone app, outside Claude:
   bookings are kept on this device, PDFs are saved/shared by the phone,
   and the page can be installed and used offline. */
(() => {
  if (self.claude && self.claude.use) return; // inside Claude: nothing to add

  const KEY = 'napa-portal-db-v1';
  const clone = v => JSON.parse(JSON.stringify(v));
  let mem = null;
  const load = () => {
    if (!mem) { try { mem = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { mem = {}; } }
    return mem;
  };
  const subs = new Set();
  const snap = c => {
    const m = load(), p = c + '/';
    return { docs: Object.keys(m).filter(k => k.startsWith(p)).map(k => ({ id: k.slice(p.length), data: () => clone(m[k]) })) };
  };
  const emit = () => subs.forEach(s => { try { s.cb(snap(s.c)); } catch (e) { console.error(e); } });
  const commit = () => {
    try { localStorage.setItem(KEY, JSON.stringify(mem)); }
    catch (e) { mem = null; throw new Error('ফোনে জায়গা নেই, সেভ হয়নি।'); }
    emit();
  };

  const db = {
    doc: p => ({
      async set(o) { load()[p] = clone(o); commit(); },
      async update(o) { const m = load(); if (!m[p]) throw new Error('বুকিংটি পাওয়া যায়নি।'); m[p] = { ...m[p], ...clone(o) }; commit(); },
      async delete() { delete load()[p]; commit(); },
      async get() { const v = load()[p]; return { exists: v !== undefined, id: p.split('/').pop(), data: () => (v === undefined ? undefined : clone(v)) }; }
    }),
    collection: c => ({
      onSnapshot(cb) { const s = { c, cb }; subs.add(s); queueMicrotask(() => cb(snap(c))); return () => subs.delete(s); }
    })
  };
  addEventListener('storage', e => { if (e.key === KEY) { mem = null; emit(); } });

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  /* iOS only saves a file from a fresh tap, so show one button to tap. */
  const shareSheet = file => new Promise(done => {
    const bar = document.createElement('div');
    bar.setAttribute('role', 'dialog');
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99;display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:14px 16px calc(14px + env(safe-area-inset-bottom));background:#0b1f4d;color:#fff;box-shadow:0 -4px 18px rgba(0,0,0,.25)';
    const t = document.createElement('span'); t.textContent = 'ফাইল তৈরি হয়েছে।'; t.style.cssText = 'flex:1 1 140px';
    const go = document.createElement('button'); go.type = 'button'; go.textContent = 'সেভ / শেয়ার করুন'; go.style.cssText = 'background:#fff;color:#0b1f4d;border-color:#fff';
    const no = document.createElement('button'); no.type = 'button'; no.textContent = 'বন্ধ'; no.style.cssText = 'background:transparent;color:#fff;border-color:#8fa3d6';
    const end = () => { bar.remove(); done(); };
    go.onclick = async () => { try { await navigator.share({ files: [file] }); } catch (e) { if (e && e.name !== 'AbortError') return; } end(); };
    no.onclick = end;
    bar.append(t, go, no); document.body.append(bar); go.focus();
  });

  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const type = blob.type || (/\.pdf$/i.test(filename) ? 'application/pdf' : 'application/octet-stream');
      if (isIOS) {
        const file = new File([blob], filename, { type });
        if (navigator.canShare && navigator.canShare({ files: [file] })) return shareSheet(file);
      }
      const u = URL.createObjectURL(new Blob([blob], { type })), a = document.createElement('a');
      a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    }
  };

  self.claude = { use: async n => (n === 'db' ? db : n === 'downloads' ? downloads : Promise.reject(new Error('unavailable'))) };

  /* Offline + keep data */
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch {}

  /* Install + backup controls, under the list */
  let installEvt = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });

  addEventListener('DOMContentLoaded', () => {
    if (/^#[th]-/.test(location.hash)) return; // passenger's ticket view
    const foot = document.querySelector('main footer'), msg = document.getElementById('msg');
    if (!foot) return;
    const say = (t, bad) => { if (!msg) return; msg.hidden = !t; msg.textContent = t || ''; msg.className = bad ? 'bad' : ''; if (t) msg.scrollIntoView({ block: 'center' }); };
    const btn = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = f; return b; };

    const box = document.createElement('section');
    box.style.cssText = 'padding:16px 0;border-top:1px solid var(--line)';
    const note = document.createElement('p');
    note.style.cssText = 'margin:0 0 10px;color:var(--mut);font-size:15px';
    note.textContent = 'বুকিংগুলো এই ফোনেই জমা থাকে। নিয়মিত ব্যাকআপ নিন।';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px';

    const pick = document.createElement('input'); pick.type = 'file'; pick.accept = '.json,application/json'; pick.hidden = true;
    pick.onchange = async () => {
      const f = pick.files[0]; pick.value = ''; if (!f) return;
      let o; try { o = JSON.parse(await f.text()); } catch { return say('ফাইলটি পড়া যায়নি। NAPA ব্যাকআপ ফাইল দিন।', true); }
      const d = o && o.napaPortalBackup === 1 && o.docs;
      const keys = d && typeof d === 'object' ? Object.keys(d).filter(k => /^trips\/[\w-]+$/.test(k) && d[k] && typeof d[k] === 'object') : [];
      if (!keys.length) return say('এটি NAPA ব্যাকআপ ফাইল নয়।', true);
      if (!confirm('ব্যাকআপের ' + keys.length + 'টি রেকর্ড এই ফোনে বসবে। একই বুকিং থাকলে ব্যাকআপেরটি থাকবে। চালিয়ে যাবেন?')) return;
      try { const m = load(); for (const k of keys) m[k] = d[k]; commit(); say('ব্যাকআপ ফেরত আনা হয়েছে।'); } catch (e) { say(e.message, true); }
    };

    const exp = btn('ব্যাকআপ নিন', async () => {
      const m = load();
      if (!Object.keys(m).length) return say('এখনো কোনো বুকিং নেই।', true);
      const blob = new Blob([JSON.stringify({ napaPortalBackup: 1, made: new Date().toISOString(), docs: m })], { type: 'application/json' });
      try { await downloads.save({ filename: 'NAPA_Portal_Backup_' + new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10) + '.json', data: blob }); say('ব্যাকআপ ফাইল তৈরি হয়েছে। নিরাপদ জায়গায় রাখুন।'); } catch (e) { say('ব্যাকআপ নেওয়া যায়নি।', true); }
    });
    const imp = btn('ব্যাকআপ ফেরত আনুন', () => pick.click());
    row.append(exp, imp, pick);
    box.append(note, row);
    foot.before(box);

    /* Install banner, top of the page, until the app is on the home screen */
    let hid = false; try { hid = !!sessionStorage.getItem('napa-install-later'); } catch {}
    if (standalone || hid) return;
    const inApp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|TikTok/i.test(navigator.userAgent);
    const bar = document.createElement('section');
    bar.id = 'napa-install';
    bar.style.cssText = 'margin:16px 0 0;padding:14px 16px;border-radius:10px;background:var(--navy);color:#fff;display:flex;flex-wrap:wrap;gap:10px;align-items:center';
    const t = document.createElement('div'); t.style.cssText = 'flex:1 1 170px';
    const h = document.createElement('b'); h.textContent = 'NAPA Portal অ্যাপ'; h.style.cssText = 'display:block;font-size:18px';
    const d = document.createElement('span'); d.textContent = 'ফোনের হোম স্ক্রিনে বসিয়ে নিন।'; d.style.cssText = 'font-size:15px;color:#cdd7f0';
    t.append(h, d);
    const steps = document.createElement('ol'); steps.hidden = true;
    steps.style.cssText = 'flex:1 1 100%;margin:4px 0 0;padding-left:22px;font-size:16px;line-height:1.7';
    const show = lines => { steps.replaceChildren(...lines.map(x => { const li = document.createElement('li'); li.textContent = x; return li; })); steps.hidden = false; };
    const go = btn('ইনস্টল করুন', async () => {
      if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice.catch(() => null); installEvt = null; if (r && r.outcome === 'accepted') bar.remove(); return; }
      if (inApp) return show(['এই পেজটি অন্য অ্যাপের ভেতরে খুলেছে।', isIOS ? 'মেনু (⋯) থেকে "Open in Safari" চাপুন।' : 'মেনু (⋮) থেকে "Open in Chrome" চাপুন।', 'তারপর আবার "ইনস্টল করুন" চাপুন।']);
      if (isIOS) return show(['Share বোতাম চাপুন (চৌকো বাক্স থেকে ওপরে তীর)।', 'তালিকা থেকে "Add to Home Screen" চাপুন।', 'ওপরে ডানে "Add" চাপুন। হয়ে গেল।']);
      show(['ব্রাউজারের মেনু (⋮) খুলুন।', '"Install app" অথবা "Add to Home screen" চাপুন।', '"Install" চাপুন। হয়ে গেল।']);
    });
    go.style.cssText = 'background:#fff;color:#0b1f4d;border-color:#fff';
    const later = btn('পরে', () => { try { sessionStorage.setItem('napa-install-later', '1'); } catch {} bar.remove(); });
    later.style.cssText = 'background:transparent;color:#fff;border-color:#8fa3d6';
    addEventListener('appinstalled', () => bar.remove());
    bar.append(t, go, later, steps);
    (msg || box).before(bar);
  });
})();
