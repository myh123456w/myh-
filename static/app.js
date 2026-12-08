/* 校园线上点餐服务平台 —— 前端单页应用 */

const API = { token: localStorage.getItem('co_token') || '', user: null, meta: null, cartCount: 0 };
const U = { canteenId: '', categoryId: '', keyword: '', sort: '', onlyOpen: false, orderTab: 'ALL' };

/* ---------------- 基础工具 ---------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function money(n) { return '¥' + Number(n || 0).toFixed(2); }
function shortTime(s) { return s ? String(s).slice(5, 16) : ''; }

/* 图片：上传后的 URL 渲染为图片，否则按 emoji 图标显示 */
function isPic(url) { return typeof url === 'string' && url.startsWith('/uploads'); }
function picTag(url, cls = '', emoji = '🍽️') {
  return isPic(url) ? `<img class="thumb-img" src="${esc(url)}" alt="">` : esc(url || emoji);
}
function avatarHtml(user, cls = 'avatar') {
  if (user && user.avatar && isPic(user.avatar)) return `<div class="${cls}"><img src="${esc(user.avatar)}" alt=""></div>`;
  return `<div class="${cls}">${esc(((user && (user.name || user.username)) || '?').slice(0, 1))}</div>`;
}
function pickImage(cb) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/png,image/jpeg,image/webp';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) return toast('图片不能超过 2MB，请压缩后再上传', true);
    if (!/^image\/(png|jpeg|jpg|webp)$/.test(f.type)) return toast('仅支持 PNG / JPG / WEBP 图片', true);
    const data = await new Promise(res => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.readAsDataURL(f);
    });
    try {
      const r = await api('/api/upload', 'POST', { data });
      toast('图片上传成功');
      cb(r.url);
    } catch (e) { toast(e.message, true); }
  };
  inp.click();
}

async function api(path, method = 'GET', body) {
  const opt = { method, headers: { 'X-Token': API.token } };
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(path, opt); } catch (e) { throw new Error('无法连接服务，请确认 server.py 正在运行'); }
  let j;
  try { j = await res.json(); } catch (e) { throw new Error('服务返回异常'); }
  if (j.code !== 0) {
    if (j.code === 401) { logout(false); }
    throw new Error(j.msg || '请求失败');
  }
  return j.data;
}

let toastTimer = null;
function toast(msg, isErr) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}

function openModal({ title, body, foot, wide }) {
  document.getElementById('modalRoot').innerHTML = `
    <div class="mask" data-close="1">
      <div class="modal ${wide ? 'wide' : ''}" data-stop="1">
        <div class="modal-head"><h3>${title}</h3><button class="x" data-a="closeModal">✕</button></div>
        <div class="modal-body">${body}</div>
        ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
      </div>
    </div>`;
}
function closeModal() { document.getElementById('modalRoot').innerHTML = ''; }

/* ---------------- 登录 ---------------- */
async function doLogin(username, password) {
  const data = await api('/api/login', 'POST', { username, password });
  API.token = data.token;
  localStorage.setItem('co_token', data.token);
  API.user = data.user;
  await boot(true);
}

function logout(tip = true) {
  if (tip) api('/api/logout', 'POST').catch(() => {});
  API.token = ''; API.user = null;
  localStorage.removeItem('co_token');
  document.getElementById('shell').classList.add('hidden');
  document.getElementById('login').classList.remove('hidden');
  document.getElementById('modalRoot').innerHTML = '';
}

/* ---------------- 导航配置 ---------------- */
const NAVS = {
  student: [
    ['home', '点餐', '🍽️'], ['cart', '购物车', '🛒'], ['orders', '我的订单', '📋'],
    ['favorites', '收藏', '❤️'], ['notices', '消息', '🔔'], ['profile', '个人中心', '👤'],
  ],
  merchant: [
    ['m-dash', '经营看板', '📊'], ['m-orders', '订单处理', '🧾'],
    ['m-dishes', '菜品管理', '🍲'], ['m-setting', '营业设置', '⚙️'], ['m-apply', '入驻信息', '📄'],
  ],
  courier: [
    ['c-pool', '接单池', '📦'], ['c-mine', '我的配送', '🛵'], ['c-stat', '配送统计', '📈'],
  ],
  reviewer: [
    ['r-apps', '入驻审核', '✅'], ['r-complaints', '投诉工单', '📮'],
    ['r-reviews', '评价管理', '💬'], ['r-dishes', '菜品抽检', '🔍'], ['r-violations', '违规台账', '📒'],
  ],
  admin: [
    ['a-dash', '数据看板', '📊'], ['a-stalls', '食堂档口', '🏫'],
    ['a-cats', '分类标签', '🏷️'], ['a-users', '用户管理', '👥'], ['a-setting', '参数配置', '⚙️'],
  ],
};

function currentKey() {
  const h = location.hash.replace(/^#\/?/, '');
  return h.split('/')[0] || 'home';
}
function go(key) { location.hash = '#/' + key; }

function renderNav() {
  const navs = NAVS[API.user.role] || [];
  document.getElementById('nav').innerHTML = navs.map(([k, t, i]) =>
    `<button class="nav-item ${currentKey() === k ? 'active' : ''}" data-a="go" data-k="${k}"><span class="ico">${i}</span>${t}</button>`
  ).join('');
  document.getElementById('mobileNav').innerHTML = navs.slice(0, 5).map(([k, t, i]) =>
    `<button class="${currentKey() === k ? 'active' : ''}" data-a="go" data-k="${k}"><span class="ico">${i}</span>${t}</button>`
  ).join('');
  document.getElementById('sideFoot').innerHTML =
    `校园点餐原型 v1.1<br>支付为模拟流程，不涉及真实资金`;
}

/* ---------------- 启动 ---------------- */
async function boot(fromLogin) {
  if (!API.token) return;
  try {
    API.user = await api('/api/me');
  } catch (e) { logout(false); return; }
  API.meta = await api('/api/meta');
  document.getElementById('login').classList.add('hidden');
  document.getElementById('shell').classList.remove('hidden');
  const u = API.user;
  document.getElementById('userChip').innerHTML =
    `${avatarHtml(u)}
     <div><b>${esc(u.name || u.username)}</b><small>${roleName(u.role)}</small></div>`;
  const cartBtn = document.getElementById('cartBtn');
  cartBtn.style.display = u.role === 'student' ? '' : 'none';
  await refreshBadge();
  if (fromLogin) {
    const first = (NAVS[u.role] || [['home']])[0][0];
    location.hash = '#/' + first;
  }
  renderNav();
  render();
}

function roleName(r) {
  return { student: '学生用户', merchant: '档口商家', courier: '配送员', reviewer: '后勤审核员', admin: '平台管理员' }[r] || r;
}
function roleTag(r) {
  const map = { student: 'green', merchant: 'orange', courier: 'blue', reviewer: 'gray', admin: 'red' };
  return `<span class="tag ${map[r] || 'gray'}">${roleName(r)}</span>`;
}

async function refreshBadge() {
  try {
    const d = await api('/api/notifications');
    const b = document.getElementById('badge');
    if (d.unread > 0) { b.textContent = d.unread; b.classList.remove('hidden'); }
    else b.classList.add('hidden');
  } catch (e) { /* 忽略 */ }
  if (API.user.role === 'student') {
    try {
      const c = await api('/api/cart');
      API.cartCount = c.items.reduce((s, i) => s + i.qty, 0);
      const btn = document.getElementById('cartBtn');
      btn.innerHTML = '🛒' + (API.cartCount ? `<i class="badge">${API.cartCount}</i>` : '');
    } catch (e) { /* 忽略 */ }
  }
}

/* ---------------- 路由渲染 ---------------- */
const VIEWS = {};

async function render() {
  if (!API.user) return;
  const key = currentKey();
  const view = VIEWS[key] || VIEWS['home'];
  const app = document.getElementById('app');
  try {
    app.innerHTML = '<div class="empty">加载中…</div>';
    app.innerHTML = await view();
    renderNav();
    document.getElementById('crumb').textContent = (NAVS[API.user.role] || []).find(n => n[0] === key)?.[1] || '校园点餐';
  } catch (e) {
    app.innerHTML = `<div class="empty"><span class="big">⚠️</span>${esc(e.message)}</div>`;
  }
}

/* ================================================================ 学生端 */
VIEWS['home'] = async function () {
  const [stalls, dishes] = await Promise.all([
    api('/api/stalls' + (U.canteenId ? '?canteen_id=' + U.canteenId : '')),
    api('/api/dishes?' + new URLSearchParams({
      canteen_id: U.canteenId, category_id: U.categoryId, keyword: U.keyword,
      sort: U.sort, only_open: U.onlyOpen ? '1' : '',
      min_price: U.minPrice || '', max_price: U.maxPrice || '',
      spicy: U.spicy || '', veg: U.veg || '', no_allergen: U.noAllergen ? '1' : '',
    }).toString()),
  ]);
  const canteens = API.meta.canteens;
  const cats = API.meta.categories;
  const banner = `
    <div class="card" style="background:linear-gradient(120deg,#16a34a,#22c55e 55%,#4ade80);color:#fff;border:0">
      <div class="between">
        <div>
          <h2 style="font-size:20px">今天想吃点什么？</h2>
          <p style="margin:8px 0 0;opacity:.9;font-size:12.5px">线上下单 · 到档口自取或送到宿舍楼下 · 高峰不用排队</p>
        </div>
        <div style="font-size:46px">🥗</div>
      </div>
    </div>`;
  const canteenTabs = `<div class="canteen-tabs" style="margin-top:16px">
      <button class="canteen-tab ${U.canteenId === '' ? 'active' : ''}" data-a="canteen" data-id="">
        <b>全部食堂</b><small>${canteens.length} 个食堂</small></button>
      ${canteens.map(c => `<button class="canteen-tab ${U.canteenId == c.id ? 'active' : ''}" data-a="canteen" data-id="${c.id}">
        <b>${esc(c.name)}</b><small>${esc(c.location || '')}</small></button>`).join('')}
    </div>`;
  const search = `
    <div class="search-bar" style="margin-top:16px">
      <div class="grow"><span>🔍</span>
        <input id="kw" placeholder="搜索菜品或档口，回车搜索" value="${esc(U.keyword)}"></div>
      <select id="sort" style="width:auto">
        <option value="">综合排序</option>
        <option value="sales" ${U.sort === 'sales' ? 'selected' : ''}>销量优先</option>
        <option value="price_asc" ${U.sort === 'price_asc' ? 'selected' : ''}>价格从低到高</option>
        <option value="price_desc" ${U.sort === 'price_desc' ? 'selected' : ''}>价格从高到低</option>
        <option value="rating" ${U.sort === 'rating' ? 'selected' : ''}>评分优先</option>
      </select>
      <label class="row small" style="gap:6px;color:#6b7a70"><input type="checkbox" id="onlyOpen" style="width:auto" ${U.onlyOpen ? 'checked' : ''}>只看营业中</label>
      <button class="btn primary" data-a="search">搜索</button>
    </div>
    <div class="filters">
      <span>价格</span>
      <input id="minP" type="number" min="0" placeholder="最低" value="${esc(U.minPrice || '')}">
      <span>—</span>
      <input id="maxP" type="number" min="0" placeholder="最高" value="${esc(U.maxPrice || '')}">
      <span style="margin-left:8px">口味</span>
      <select id="spicySel">
        <option value="">不限</option>
        <option value="1" ${U.spicy === '1' ? 'selected' : ''}>辣</option>
        <option value="0" ${U.spicy === '0' ? 'selected' : ''}>不辣</option>
      </select>
      <span style="margin-left:8px">荤素</span>
      <select id="vegSel">
        <option value="">不限</option>
        <option value="0" ${U.veg === '0' ? 'selected' : ''}>荤菜</option>
        <option value="1" ${U.veg === '1' ? 'selected' : ''}>素菜</option>
      </select>
      <label class="row" style="gap:6px;margin-left:8px"><input type="checkbox" id="noAller" style="width:auto" ${U.noAllergen ? 'checked' : ''}>排除含过敏原</label>
      <button class="btn ghost sm" data-a="resetFilter">重置筛选</button>
    </div>
    <div class="chips" style="margin-top:12px">
      <button class="chip ${U.categoryId === '' ? 'active' : ''}" data-a="cat" data-id="">全部品类</button>
      ${cats.map(c => `<button class="chip ${U.categoryId == c.id ? 'active' : ''}" data-a="cat" data-id="${c.id}">${esc(c.name)}</button>`).join('')}
    </div>`;

  const stallHtml = stalls.length ? stalls.map(s => `
    <div class="stall-row">
      <div class="stall-logo">${esc(s.cover || '🍽️')}</div>
      <div style="flex:1;min-width:0">
        <div class="row" style="gap:8px">
          <b>${esc(s.name)}</b>
          ${s.business_open ? '<span class="tag green">营业中</span>' : '<span class="tag gray">休息中</span>'}
          <span class="tag">${esc(s.category || '')}</span>
        </div>
        <div class="dish-meta" style="margin-top:5px">
          <span>${esc(s.canteen_name || '')}</span><span>·</span>
          <span>${s.dish_count} 个菜品</span><span>·</span>
          <span class="stars">★ ${Number(s.rating).toFixed(1)}</span><span>·</span>
          <span>${esc(s.hours || '')}</span>
        </div>
      </div>
      <button class="btn ghost sm" data-a="stall" data-id="${s.id}">进店选餐</button>
    </div>`).join('') : '<div class="empty"><span class="big">🏫</span>该食堂暂无营业档口</div>';

  const dishHtml = dishes.length ? dishes.map(d => `
    <div class="dish-card">
      <div class="dish-thumb">${picTag(d.image)}</div>
      <div class="dish-body">
        <h4>${esc(d.name)}</h4>
        <div class="dish-meta">
          <span>${esc(d.stall_name)}</span>
          <span class="stars">★ ${Number(d.rating).toFixed(1)}</span>
          <span>月售 ${d.sales_total}</span>
        </div>
        <div class="dish-meta"><span>${esc(d.canteen_name || '')}</span>
          ${d.allergens && d.allergens !== '无' ? `<span class="tag red">过敏原：${esc(d.allergens)}</span>` : ''}
        </div>
        <div class="dish-foot">
          <div><span class="price"><small>¥</small>${Number(d.price).toFixed(2)}</span>
            <span class="small muted" style="margin-left:6px">剩 ${d.remain} 份</span></div>
          ${d.on_sale
      ? `<button class="btn primary sm" data-a="dish" data-id="${d.id}">选规格</button>`
      : `<button class="btn sm" disabled>${d.soldout ? '已售罄' : '未营业'}</button>`}
        </div>
      </div>
    </div>`).join('') : '<div class="empty" style="grid-column:1/-1"><span class="big">🍽️</span>没有找到符合条件的菜品</div>';

  return `${banner}${canteenTabs}${search}
    <div class="card" style="margin-top:16px">
      <div class="between"><h3 style="font-size:15px">档口列表</h3><span class="small muted">共 ${stalls.length} 个档口</span></div>
      <div style="margin-top:6px">${stallHtml}</div>
    </div>
    <div style="margin-top:20px">
      <div class="between" style="margin-bottom:12px">
        <h3 style="font-size:15px">菜品推荐</h3><span class="small muted">共 ${dishes.length} 个菜品</span>
      </div>
      <div class="grid g3">${dishHtml}</div>
    </div>`;
};

VIEWS['stall'] = async function () {
  const id = location.hash.split('/')[2];
  const s = await api('/api/stalls/' + id);
  const dishes = s.dishes;
  const cats = [...new Set(dishes.map(d => d.category_id))];
  const catName = cid => (API.meta.categories.find(c => c.id == cid) || {}).name || '其他';
  const list = dishes.length ? dishes.map(d => `
    <div class="dish-card">
      <div class="dish-thumb">${picTag(d.image)}</div>
      <div class="dish-body">
        <h4>${esc(d.name)}</h4>
        <div class="dish-meta"><span class="tag">${esc(catName(d.category_id))}</span>
          <span>月售 ${d.sales_total}</span><span class="stars">★ ${Number(d.rating).toFixed(1)}</span></div>
        <div class="dish-meta">${d.ingredients ? '主料：' + esc(d.ingredients) : ''}
          ${d.allergens && d.allergens !== '无' ? `<span class="tag red">过敏原：${esc(d.allergens)}</span>` : ''}</div>
        <div class="dish-foot">
          <div><span class="price"><small>¥</small>${Number(d.price).toFixed(2)}</span>
            <span class="small muted" style="margin-left:6px">剩 ${d.remain} 份</span></div>
          ${d.on_sale ? `<button class="btn primary sm" data-a="dish" data-id="${d.id}">选规格</button>`
      : `<button class="btn sm" disabled>${d.soldout ? '已售罄' : '未营业'}</button>`}
        </div>
      </div>
    </div>`).join('') : '<div class="empty"><span class="big">🍽️</span>该档口暂无在售菜品</div>';

  const reviews = s.reviews.length ? s.reviews.map(r => `
    <div style="padding:10px 0;border-bottom:1px solid #f2f6f3">
      <div class="between"><b style="font-size:13px">${esc(r.user_name || '匿名')}</b>
        <span class="stars">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span></div>
      <div class="small muted" style="margin-top:4px">${esc(r.content || '默认好评')}</div>
    </div>`).join('') : '<div class="small muted">暂无评价</div>';

  return `
    <button class="btn ghost sm" data-a="go" data-k="home">← 返回点餐</button>
    <div class="card" style="margin-top:12px;display:flex;gap:16px;align-items:center;flex-wrap:wrap">
      <div class="stall-logo" style="width:64px;height:64px;font-size:32px">${esc(s.cover || '🍽️')}</div>
      <div style="flex:1;min-width:200px">
        <div class="row" style="gap:8px"><h2 style="font-size:18px">${esc(s.name)}</h2>
          ${s.business_open ? '<span class="tag green">营业中</span>' : '<span class="tag gray">休息中</span>'}
          <span class="tag">${esc(s.category || '')}</span></div>
        <div class="dish-meta" style="margin-top:6px">
          <span>${esc(s.canteen_name || '')}</span><span>·</span>
          <span>${esc(s.hours || '')}</span><span>·</span><span class="stars">★ ${Number(s.rating).toFixed(1)}</span>
        </div>
      </div>
      <button class="btn ghost" data-a="favStall" data-id="${s.id}">❤ 收藏档口</button>
    </div>
    <div class="grid g3" style="margin-top:16px">${list}</div>
    <div class="card" style="margin-top:16px"><h3 style="font-size:15px;margin-bottom:8px">用户评价</h3>${reviews}</div>`;
};

VIEWS['cart'] = async function () {
  const cart = await api('/api/cart');
  if (!cart.items.length) {
    return `<div class="card"><div class="empty"><span class="big">🛒</span>购物车还是空的
      <div style="margin-top:14px"><button class="btn primary" data-a="go" data-k="home">去点餐</button></div></div></div>`;
  }
  const stallId = cart.items[0].stall_id;
  const sameStall = cart.items.every(i => i.stall_id === stallId);
  const fee = API.meta.settings.delivery_fee;
  const minMin = API.meta.settings.min_reserve_minutes;
  window.__cartTotal = cart.total;
  const lines = cart.items.map(i => `
    <div class="cart-line">
      <input type="checkbox" class="cart-check" value="${i.id}" style="width:auto;flex:none">
      <div class="cart-thumb">${picTag(i.image)}</div>
      <div style="flex:1;min-width:0">
        <b>${esc(i.name)}</b>
        <div class="dish-meta" style="margin-top:3px">
          <span>${esc(i.stall_name)}</span>${i.spec ? `<span class="tag">${esc(i.spec)}</span>` : ''}
        </div>
        <div class="small ${i.remain < i.qty ? '' : 'muted'}" style="${i.remain < i.qty ? 'color:#dc2626' : ''}">
          单价 ${money(i.unit_price)} · 库存 ${i.remain} 份</div>
      </div>
      <div class="qty">
        <button data-a="qty" data-id="${i.id}" data-v="${i.qty - 1}">−</button>
        <span>${i.qty}</span>
        <button data-a="qty" data-id="${i.id}" data-v="${i.qty + 1}">+</button>
      </div>
      <b style="width:72px;text-align:right">${money(i.subtotal)}</b>
      <button class="btn danger sm" data-a="delCart" data-id="${i.id}">删除</button>
    </div>`).join('');
  const now = new Date(Date.now() + 30 * 60000);
  const pad = n => String(n).padStart(2, '0');
  const minTime = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return `
    <div class="page-head"><div><h2>购物车</h2><p>同一订单只能来自一个档口，请确认取餐方式后提交</p></div>
      <button class="btn ghost sm" data-a="go" data-k="home">继续点餐</button></div>
    <div class="grid cart-layout">
      <div class="card">
        <div class="between" style="padding-bottom:10px;border-bottom:1px solid #f2f6f3">
          <div class="row">
            <label class="row small" style="gap:6px"><input type="checkbox" style="width:auto" data-a="selAll">全选</label>
            <button class="btn ghost sm" data-a="delSelected">删除选中</button>
          </div>
          <span class="small muted">共 ${cart.items.length} 项商品</span>
        </div>
        ${lines}
        ${sameStall ? '' : '<div class="tag red" style="margin-top:10px">购物车含多个档口菜品，请分开下单</div>'}
      </div>
      <div>
        <div class="card">
          <h3 style="font-size:15px">取餐方式</h3>
          <div class="row" style="margin-top:10px">
            <label class="row small" style="gap:6px"><input type="radio" name="pt" value="self" checked style="width:auto">档口自取</label>
            <label class="row small" style="gap:6px"><input type="radio" name="pt" value="delivery" style="width:auto">宿舍楼配送（配送费 ${money(fee)}）</label>
          </div>
          <div id="deliveryBox" class="stack" style="margin-top:12px;display:none">
            <label class="small muted">宿舍楼栋 / 取餐点
              <input id="dorm" value="${esc(API.user.dorm || '')}" placeholder="如 6号楼东侧取餐点"></label>
          </div>
          <label class="small muted" style="display:block;margin-top:12px">预约取餐时间（可不填）
            <input type="datetime-local" id="reserve" min="${minTime}" value="${minTime}">
            <span class="small" style="color:#98a89e">需至少提前 ${minMin} 分钟</span></label>
          <label class="small muted" style="display:block;margin-top:12px">备注
            <textarea id="remark" placeholder="如：不要香菜、少辣"></textarea></label>
        </div>
        <div class="card checkout">
          <div class="summary">
            <div class="line"><span>商品金额</span><b>${money(cart.total)}</b></div>
            <div class="line"><span>配送费</span><b id="feeLine">¥0.00</b></div>
            <div class="line"><span>合计</span><span class="total" id="totalLine">${money(cart.total)}</span></div>
            <div class="small muted">本项目为课程原型，支付流程为模拟，不产生真实资金流转。</div>
            <button class="btn primary block" data-a="submitOrder" ${sameStall ? '' : 'disabled'}>提交订单并模拟支付</button>
          </div>
        </div>
      </div>
    </div>`;
};

VIEWS['orders'] = async function () {
  const tab = U.orderTab;
  const list = await api('/api/orders?status=' + tab);
  const tabs = [['ALL', '全部'], ['PENDING', '待接单'], ['MAKING', '制作中'], ['READY', '待取餐'], ['DELIVERING', '配送中'], ['DONE', '已完成'], ['CANCELED', '已取消'], ['COMPLAINING', '投诉中']];
  return `
    <div class="page-head"><div><h2>我的订单</h2><p>共 ${list.length} 条订单记录</p></div></div>
    <div class="tabs">${tabs.map(([k, t]) => `<button class="${tab === k ? 'active' : ''}" data-a="orderTab" data-k="${k}">${t}</button>`).join('')}</div>
    ${list.length ? list.map(o => orderCard(o, 'student')).join('') : '<div class="card"><div class="empty"><span class="big">🧾</span>暂无订单</div></div>'}`;
};

/* ---------------- 订单卡片 ---------------- */
function statusTag(s) {
  const cls = { PENDING: 'orange', MAKING: 'blue', READY: 'green', DELIVERING: 'blue', DONE: 'gray', CANCELED: 'gray', COMPLAINING: 'red' }[s] || 'gray';
  const txt = { PENDING: '待接单', MAKING: '制作中', READY: '待取餐', DELIVERING: '配送中', DONE: '已完成', CANCELED: '已取消', COMPLAINING: '投诉中' }[s] || s;
  return `<span class="tag ${cls}">${txt}</span>`;
}

function orderCard(o, role) {
  const items = o.items.map(i => `<span class="order-item">${esc(i.dish_name)}${i.spec ? ' · ' + esc(i.spec) : ''} × ${i.qty}</span>`).join('');
  const acts = [];
  if (role === 'student') {
    if (o.status === 'PENDING') acts.push(['cancel', '取消订单', 'ghost']);
    if (o.status === 'READY' && o.pickup_type === 'self') acts.push(['pickup', '确认取餐', 'primary']);
    if (o.status === 'READY' && o.pickup_type === 'delivery') acts.push(['', '等待配送员取餐', 'ghost']);
    if (o.status === 'DONE') {
      if (!o.review) acts.push(['review', '评价', 'primary']);
      acts.push(['again', '再来一单', 'ghost']);
      if (!o.complaint) acts.push(['complaint', '投诉', 'ghost']);
    }
    if (o.status === 'DELIVERING') acts.push(['', '配送中，请留意通知', 'ghost']);
  } else if (role === 'merchant') {
    if (o.status === 'PENDING') { acts.push(['accept', '接单', 'primary']); acts.push(['reject', '拒单', 'danger']); }
    if (o.status === 'MAKING') acts.push(['ready', '出餐完成', 'primary']);
  } else if (role === 'courier') {
    if (o.status === 'READY' && !o.courier_id) acts.push(['grab', '抢单', 'primary']);
    if (o.status === 'DELIVERING') { acts.push(['completed', '确认送达', 'primary']); acts.push(['exception', '异常上报', 'ghost']); }
  }
  return `
  <div class="order-card">
    <div class="order-top">
      <div>
        <div class="row" style="gap:8px"><b>${esc(o.stall_name)}</b>${statusTag(o.status)}
          <span class="tag">${o.pickup_type === 'self' ? '档口自取' : '宿舍配送'}</span></div>
        <div class="order-no">订单号 ${o.order_no} · ${shortTime(o.created_at)}</div>
      </div>
      <div style="text-align:right">
        <div class="price">${money(o.amount)}</div>
        <div class="small muted">${o.pay_status === 'paid' ? '已模拟支付' : '未支付'}</div>
      </div>
    </div>
    ${role === 'merchant' || role === 'courier' ? `<div class="small muted" style="margin-top:6px">
        下单人：${esc(o.student_name)} ${o.student_dorm ? '· ' + esc(o.student_dorm) : ''} ${o.remark ? '· 备注：' + esc(o.remark) : ''}</div>` : ''}
    <div class="order-items">${items}</div>
    ${o.pickup_code ? `<div class="row" style="margin-top:8px">
      <span class="small muted">出餐号</span><span class="code-pill">${esc(o.pickup_code)}</span>
      ${o.reserve_time ? `<span class="small muted">预约取餐：${esc(o.reserve_time)}</span>` : ''}
      ${o.dorm && o.pickup_type === 'delivery' ? `<span class="small muted">送至：${esc(o.dorm)}</span>` : ''}
      ${o.courier_name ? `<span class="small muted">配送员：${esc(o.courier_name)}</span>` : ''}</div>` : ''}
    ${o.cancel_reason ? `<div class="small" style="color:#dc2626;margin-top:6px">取消原因：${esc(o.cancel_reason)}</div>` : ''}
    ${o.complaint ? `<div class="small muted" style="margin-top:6px">投诉：${esc(o.complaint.type)} · ${o.complaint.status === 'done' ? '已处理：' + esc(o.complaint.result || '') : '处理中'}</div>` : ''}
    ${o.review ? `<div class="small muted" style="margin-top:6px">我的评价：<span class="stars">${'★'.repeat(o.review.stars)}</span> ${esc(o.review.content || '')}</div>` : ''}
    ${acts.length ? `<div class="divider"></div><div class="row" style="justify-content:flex-end">
      ${acts.map(([a, t, c]) => a ? `<button class="btn ${c} sm" data-a="orderAct" data-id="${o.id}" data-op="${a}">${t}</button>`
      : `<span class="small muted">${t}</span>`).join('')}</div>` : ''}
  </div>`;
}

VIEWS['favorites'] = async function () {
  const list = await api('/api/favorites');
  if (!list.length) return `<div class="card"><div class="empty"><span class="big">❤️</span>还没有收藏任何菜品或档口</div></div>`;
  return `<div class="page-head"><div><h2>我的收藏</h2><p>${list.length} 项收藏</p></div></div>
    <div class="grid g3">${list.map(f => {
    const o = f.object;
    if (f.type === 'dish') {
      return `<div class="dish-card"><div class="dish-thumb">${esc(o.image || '🍽️')}</div>
        <div class="dish-body"><h4>${esc(o.name)}</h4>
        <div class="dish-meta"><span>月售 ${o.sales_total}</span><span class="stars">★ ${Number(o.rating).toFixed(1)}</span></div>
        <div class="dish-foot"><span class="price"><small>¥</small>${Number(o.price).toFixed(2)}</span>
        <button class="btn primary sm" data-a="dish" data-id="${o.id}">去下单</button></div></div></div>`;
    }
    return `<div class="card"><div class="row"><div class="stall-logo">${esc(o.cover || '🍽️')}</div>
      <div><b>${esc(o.name)}</b><div class="small muted">${esc(o.category || '')} · ${esc(o.hours || '')}</div></div></div>
      <div class="row" style="margin-top:12px"><button class="btn primary sm" data-a="stall" data-id="${o.id}">进店</button>
      <button class="btn ghost sm" data-a="favStall" data-id="${o.id}">取消收藏</button></div></div>`;
  }).join('')}</div>`;
};

VIEWS['notices'] = async function () {
  const d = await api('/api/notifications');
  await api('/api/notifications/read', 'POST');
  refreshBadge();
  if (!d.items.length) return `<div class="card"><div class="empty"><span class="big">🔔</span>暂无消息</div></div>`;
  return `<div class="page-head"><div><h2>消息中心</h2><p>订单提醒、出餐与取餐通知、投诉处理结果</p></div></div>
    <div class="card">${d.items.map(n => `
      <div style="padding:12px 0;border-bottom:1px solid #f2f6f3">
        <div class="between"><b style="font-size:13.5px">${esc(n.title)}</b>
          <span class="small muted">${shortTime(n.created_at)}</span></div>
        <div class="small muted" style="margin-top:5px">${esc(n.content)}</div>
      </div>`).join('')}</div>`;
};

VIEWS['profile'] = async function () {
  const u = API.user;
  return `<div class="page-head"><div><h2>个人中心</h2><p>${roleName(u.role)} · ${esc(u.username)}</p></div>${roleTag(u.role)}</div>
    <div class="card" style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">
      ${avatarHtml(u, 'avatar-xl')}
      <div style="flex:1;min-width:180px">
        <h3 style="font-size:17px">${esc(u.name || u.username)}</h3>
        <div class="small muted" style="margin-top:5px">${roleName(u.role)}${u.student_no ? ' · ' + esc(u.student_no) : ''}${u.dorm ? ' · ' + esc(u.dorm) : ''}</div>
        <div class="small muted" style="margin-top:4px">支持 PNG / JPG / WEBP，不超过 2MB，图片会校验文件类型</div>
      </div>
      <div class="row">
        <button class="btn primary sm" data-a="pickAvatar">上传 / 更换头像</button>
        ${u.avatar ? `<button class="btn ghost sm" data-a="clearAvatar">移除头像</button>` : ''}
      </div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3 style="font-size:15px;margin-bottom:12px">基本资料</h3>
        <div class="stack">
          <label class="small muted">姓名<input id="pName" value="${esc(u.name || '')}"></label>
          <label class="small muted">手机号<input id="pPhone" value="${esc(u.phone || '')}"></label>
          <label class="small muted">宿舍楼栋 / 默认取餐点<input id="pDorm" value="${esc(u.dorm || '')}"></label>
          <button class="btn primary" data-a="saveProfile">保存资料</button>
        </div>
      </div>
      <div class="card"><h3 style="font-size:15px;margin-bottom:12px">修改密码</h3>
        <div class="stack">
          <label class="small muted">原密码<input id="pwOld" type="password"></label>
          <label class="small muted">新密码（至少 6 位）<input id="pwNew" type="password"></label>
          <button class="btn" data-a="changePwd">修改密码</button>
        </div>
        <div class="divider"></div>
        <div class="small muted">当前角色：${roleName(u.role)}<br>学号 / 工号：${esc(u.student_no || '—')}</div>
      </div>
    </div>`;
};

/* ================================================================ 商家端 */
VIEWS['m-orders'] = async function () {
  const tab = U.orderTab;
  const list = await api('/api/orders?status=' + tab);
  const tabs = [['ALL', '全部'], ['PENDING', '待接单'], ['MAKING', '制作中'], ['READY', '待取餐'], ['DELIVERING', '配送中'], ['DONE', '已完成']];
  return `<div class="page-head"><div><h2>订单处理</h2><p>接单后按序出餐，出餐号由系统自动生成</p></div>
    <button class="btn ghost sm" data-a="refresh">刷新</button></div>
    <div class="tabs">${tabs.map(([k, t]) => `<button class="${tab === k ? 'active' : ''}" data-a="orderTab" data-k="${k}">${t}</button>`).join('')}</div>
    ${list.length ? list.map(o => orderCard(o, 'merchant')).join('') : '<div class="card"><div class="empty"><span class="big">🧾</span>暂无订单</div></div>'}`;
};

VIEWS['m-dash'] = async function () {
  const [d, stall] = await Promise.all([api('/api/merchant/overview'), api('/api/merchant/stall')]);
  const maxHot = Math.max(1, ...d.hot.map(h => h.qty));
  return `<div class="page-head"><div><h2>经营看板</h2><p>${esc(stall.name)} · ${esc(stall.canteen_name || '')}</p></div>
    <div class="row"><span class="tag ${stall.status === 'approved' ? 'green' : 'orange'}">${stall.status === 'approved' ? '已通过审核' : '待审核'}</span>
    <span class="tag ${stall.business_open ? 'green' : 'gray'}">${stall.business_open ? '营业中' : '休息中'}</span></div></div>
    <div class="grid g4">
      <div class="stat"><div class="k">今日订单</div><div class="v">${d.today_orders}<small>单</small></div><div class="d">待接单 ${d.pending} 单</div></div>
      <div class="stat"><div class="k">今日营业额（模拟）</div><div class="v">${money(d.today_amount)}</div><div class="d">累计 ${money(d.total_amount)}</div></div>
      <div class="stat"><div class="k">平均出餐时长</div><div class="v">${d.avg_ready}<small>分钟</small></div><div class="d">接单至出餐完成</div></div>
      <div class="stat"><div class="k">档口评分</div><div class="v">${Number(stall.rating).toFixed(1)}<small>分</small></div><div class="d">${'★'.repeat(Math.round(stall.rating))}</div></div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3 style="font-size:15px;margin-bottom:6px">热销菜品 TOP5</h3>
        <div class="hbar" style="margin-top:12px">${d.hot.length ? d.hot.map(h => `
          <div class="item"><span>${esc(h.dish_name)}</span>
          <span class="track"><i style="width:${Math.round(h.qty / maxHot * 100)}%"></i></span>
          <b style="text-align:right">${h.qty} 份</b></div>`).join('') : '<div class="small muted">暂无数据</div>'}</div>
      </div>
      <div class="card"><h3 style="font-size:15px;margin-bottom:10px">最新评价</h3>
        ${d.reviews.length ? d.reviews.map(r => `<div style="padding:9px 0;border-bottom:1px solid #f2f6f3">
          <div class="between"><b class="small">${esc(r.user_name || '匿名')}</b>
            <span class="stars">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span></div>
          <div class="small muted" style="margin-top:3px">${esc(r.content || '默认好评')}</div>
          <div class="row" style="margin-top:5px;justify-content:flex-end">
            ${r.appeal_status === 'pending' ? '<span class="tag orange">申诉处理中</span>'
      : r.appeal_status === 'accepted' ? '<span class="tag green">申诉通过·已屏蔽</span>'
        : r.appeal_status === 'rejected' ? '<span class="tag gray">申诉未通过</span>'
          : `<button class="btn ghost sm" data-a="appeal" data-id="${r.id}">差评申诉</button>`}
          </div></div>`).join('')
      : '<div class="small muted">暂无评价</div>'}
      </div>
    </div>`;
};

VIEWS['m-dishes'] = async function () {
  const list = await api('/api/merchant/dishes');
  const cats = API.meta.categories;
  const catName = id => (cats.find(c => c.id == id) || {}).name || '—';
  return `<div class="page-head"><div><h2>菜品管理</h2><p>共 ${list.length} 个菜品，售罄后学生端自动禁售</p></div>
    <button class="btn primary" data-a="addDish">＋ 新增菜品</button></div>
    <div class="card" style="padding:8px 14px">
      <table class="table"><thead><tr><th>菜品</th><th>分类</th><th>价格</th><th>今日库存</th><th>已售</th><th>状态</th><th class="actions">操作</th></tr></thead>
      <tbody>${list.map(d => `<tr>
        <td><div class="row" style="gap:8px"><span class="dish-thumb" style="width:38px;height:38px;border-radius:9px;font-size:19px;flex:none">${picTag(d.image)}</span>
          <div><b>${esc(d.name)}</b><div class="small muted">${esc(d.ingredients || '')}</div></div></div></td>
        <td>${catName(d.category_id)}</td>
        <td><b class="price" style="font-size:13px">${money(d.price)}</b></td>
        <td>${d.daily_stock}</td>
        <td>${d.sold_today}</td>
        <td>${d.soldout ? '<span class="tag red">已售罄</span>' : d.on_shelf ? '<span class="tag green">在售</span>' : '<span class="tag gray">已下架</span>'}</td>
        <td class="actions">
          <button class="btn ghost sm" data-a="editDish" data-id="${d.id}">编辑</button>
          ${d.on_shelf ? `<button class="btn ghost sm" data-a="soldout" data-id="${d.id}">一键估清</button>
            <button class="btn danger sm" data-a="toggleDish" data-id="${d.id}" data-v="0">下架</button>`
      : `<button class="btn primary sm" data-a="toggleDish" data-id="${d.id}" data-v="1">上架</button>`}
        </td></tr>`).join('') || '<tr><td colspan="7" class="empty">还没有菜品，点击右上角新增</td></tr>'}</tbody></table>
    </div>`;
};

VIEWS['m-setting'] = async function () {
  const s = await api('/api/merchant/stall');
  return `<div class="page-head"><div><h2>营业设置</h2><p>营业时段、自动接单与单量上限</p></div></div>
    <div class="grid g2">
      <div class="card"><h3 style="font-size:15px;margin-bottom:12px">营业状态</h3>
        <div class="stack">
          <label class="row small" style="gap:8px"><input type="checkbox" id="openSw" style="width:auto" ${s.business_open ? 'checked' : ''}>开门营业（关闭后学生端不可下单）</label>
          <label class="row small" style="gap:8px"><input type="checkbox" id="autoSw" style="width:auto" ${s.auto_accept ? 'checked' : ''}>自动接单</label>
          <label class="small muted">营业时段<input id="hours" value="${esc(s.hours || '')}" placeholder="10:30-13:30,16:30-19:30"></label>
          <label class="small muted">单日接单上限<input id="limit" type="number" value="${s.daily_limit}"></label>
          <button class="btn primary" data-a="saveSetting">保存设置</button>
        </div>
      </div>
      <div class="card"><h3 style="font-size:15px;margin-bottom:12px">档口信息</h3>
        <dl class="kv">
          <dt>档口名称</dt><dd>${esc(s.name)}</dd>
          <dt>所属食堂</dt><dd>${esc(s.canteen_name || '')}</dd>
          <dt>经营品类</dt><dd>${esc(s.category || '')}</dd>
          <dt>营业执照</dt><dd class="mono">${esc(s.license || '—')}</dd>
          <dt>食品经营许可证</dt><dd class="mono">${esc(s.health_cert || '—')}</dd>
          <dt>审核状态</dt><dd>${s.status === 'approved' ? '<span class="tag green">已通过</span>' : s.status === 'pending' ? '<span class="tag orange">审核中</span>' : '<span class="tag red">未通过：' + esc(s.reject_reason || '') + '</span>'}</dd>
        </dl>
        <div class="divider"></div>
        <div class="small muted">档口资质变更请到「入驻信息」重新提交，由后勤审核。</div>
      </div>
    </div>`;
};

VIEWS['m-apply'] = async function () {
  let s = null;
  try { s = await api('/api/merchant/stall'); } catch (e) { s = null; }
  const canteens = API.meta.canteens;
  return `<div class="page-head"><div><h2>入驻信息</h2><p>提交档口资质，审核通过后才能接收订单</p></div>
    ${s ? `<span class="tag ${s.status === 'approved' ? 'green' : s.status === 'pending' ? 'orange' : 'red'}">
      ${s.status === 'approved' ? '已通过审核' : s.status === 'pending' ? '审核中' : '未通过'}</span>` : ''}</div>
    <div class="card" style="max-width:620px">
      <div class="stack">
        <label class="small muted">档口名称<input id="aName" value="${esc(s?.name || '')}" placeholder="如 川味小炒"></label>
        <label class="small muted">所属食堂<select id="aCanteen">${canteens.map(c => `<option value="${c.id}" ${s && s.canteen_id == c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="small muted">经营品类<input id="aCat" value="${esc(s?.category || '')}" placeholder="如 小炒 / 面食 / 饮品"></label>
        <label class="small muted">营业执照编号<input id="aLicense" value="${esc(s?.license || '')}"></label>
        <label class="small muted">食品经营许可证编号<input id="aHealth" value="${esc(s?.health_cert || '')}"></label>
        <label class="small muted">营业时段<input id="aHours" value="${esc(s?.hours || '10:30-13:30,16:30-19:30')}"></label>
        <div class="grid g2" style="gap:12px">
          <div>
            <div class="small muted" style="margin-bottom:6px">营业执照照片</div>
            <div class="upload-box" data-a="pickLicense">
              <div class="preview" id="licPrev">${s?.license_img && isPic(s.license_img) ? `<img src="${esc(s.license_img)}" alt="">` : '📄'}</div>
              <div><b style="font-size:13px">上传营业执照</b><div class="hint">PNG / JPG，≤2MB</div></div>
            </div>
            <input type="hidden" id="aLicenseImg" value="${esc(s?.license_img || '')}">
          </div>
          <div>
            <div class="small muted" style="margin-bottom:6px">食品经营许可证照片</div>
            <div class="upload-box" data-a="pickHealth">
              <div class="preview" id="heaPrev">${s?.health_cert_img && isPic(s.health_cert_img) ? `<img src="${esc(s.health_cert_img)}" alt="">` : '📄'}</div>
              <div><b style="font-size:13px">上传许可证</b><div class="hint">PNG / JPG，≤2MB</div></div>
            </div>
            <input type="hidden" id="aHealthImg" value="${esc(s?.health_cert_img || '')}">
          </div>
        </div>
        <button class="btn primary" data-a="submitApply">提交审核</button>
        <div class="small muted">提示：本项目为课程原型，资质编号仅做示例校验，不联网核验。</div>
      </div>
    </div>`;
};

/* ================================================================ 配送端 */
VIEWS['c-pool'] = async function () {
  const list = await api('/api/orders?scope=pool');
  const tabs = `<div class="tabs"><button class="active">可抢单 ${list.length}</button></div>`;
  return `<div class="page-head"><div><h2>配送接单池</h2><p>按宿舍楼栋、下单时间排序，先抢先得</p></div>
    <button class="btn ghost sm" data-a="refresh">刷新</button></div>
    ${tabs}
    ${list.length ? list.map(o => orderCard(o, 'courier')).join('') : '<div class="card"><div class="empty"><span class="big">📦</span>当前没有待配送订单</div></div>'}`;
};

VIEWS['c-mine'] = async function () {
  const list = await api('/api/orders?scope=mine');
  return `<div class="page-head"><div><h2>我的配送</h2><p>取餐后送达宿舍楼取餐点并确认送达</p></div>
    <button class="btn ghost sm" data-a="refresh">刷新</button></div>
    ${list.length ? list.map(o => orderCard(o, 'courier')).join('') : '<div class="card"><div class="empty"><span class="big">🛵</span>还没有配送记录，去接单池看看</div></div>'}`;
};

VIEWS['c-stat'] = async function () {
  const d = await api('/api/courier/stats');
  return `<div class="page-head"><div><h2>配送统计</h2><p>${esc(API.user.name)} · 配送员</p></div></div>
    <div class="grid g3">
      <div class="stat"><div class="k">累计完成</div><div class="v">${d.total}<small>单</small></div></div>
      <div class="stat"><div class="k">今日完成</div><div class="v">${d.today}<small>单</small></div></div>
      <div class="stat"><div class="k">准时率</div><div class="v">${d.on_time_rate}<small>%</small></div></div>
    </div>
    <div class="card" style="margin-top:16px"><h3 style="font-size:15px;margin-bottom:10px">历史配送</h3>
      <table class="table"><thead><tr><th>订单号</th><th>档口</th><th>送达地址</th><th>送达时间</th><th>状态</th></tr></thead>
      <tbody>${d.history.map(o => `<tr><td class="mono small">${esc(o.order_no)}</td><td>${esc(o.stall_name)}</td>
        <td>${esc(o.dorm || '—')}</td><td class="small">${esc(o.delivered_at || '—')}</td><td>${statusTag(o.status)}</td></tr>`).join('')
      || '<tr><td colspan="5" class="empty">暂无记录</td></tr>'}</tbody></table>
    </div>`;
};

/* ================================================================ 审核后台 */
VIEWS['r-apps'] = async function () {
  const list = await api('/api/review/applications');
  return `<div class="page-head"><div><h2>入驻审核</h2><p>核验营业执照、食品经营许可证与从业人员健康证</p></div></div>
    <div class="card" style="padding:8px 14px"><table class="table">
      <thead><tr><th>档口</th><th>食堂 / 品类</th><th>资质编号</th><th>申请人</th><th>状态</th><th class="actions">操作</th></tr></thead>
      <tbody>${list.map(s => `<tr>
        <td><b>${esc(s.name)}</b><div class="small muted">${esc(s.hours || '')}</div></td>
        <td>${esc(s.canteen_name || '')}<div class="small muted">${esc(s.category || '')}</div></td>
        <td class="small mono">${esc(s.license || '—')}<div class="muted">${esc(s.health_cert || '')}</div>
          <div class="row" style="margin-top:6px;gap:6px">
            ${s.license_img && isPic(s.license_img) ? `<img class="pic sm" src="${esc(s.license_img)}" alt="营业执照" data-a="viewPic" data-src="${esc(s.license_img)}">` : ''}
            ${s.health_cert_img && isPic(s.health_cert_img) ? `<img class="pic sm" src="${esc(s.health_cert_img)}" alt="许可证" data-a="viewPic" data-src="${esc(s.health_cert_img)}">` : ''}
          </div></td>
        <td>${esc(s.owner_name || '')}<div class="small muted">${esc(s.owner_username || '')}</div></td>
        <td>${s.status === 'approved' ? '<span class="tag green">已通过</span>' : s.status === 'pending' ? '<span class="tag orange">待审核</span>' : '<span class="tag red">已驳回</span>'}</td>
        <td class="actions">${s.status === 'pending'
      ? `<button class="btn primary sm" data-a="appr" data-id="${s.id}" data-v="1">通过</button>
             <button class="btn danger sm" data-a="appr" data-id="${s.id}" data-v="0">驳回</button>`
      : s.status === 'approved' ? `<button class="btn danger sm" data-a="appr" data-id="${s.id}" data-v="0">暂停营业</button>`
        : `<button class="btn ghost sm" data-a="appr" data-id="${s.id}" data-v="1">恢复</button>`}
        </td></tr>`).join('')}</tbody></table></div>`;
};

VIEWS['r-complaints'] = async function () {
  const list = await api('/api/review/complaints');
  return `<div class="page-head"><div><h2>投诉工单</h2><p>核验订单与出餐记录后给出处理结果</p></div></div>
    <div class="card" style="padding:8px 14px"><table class="table">
      <thead><tr><th>订单号</th><th>档口</th><th>投诉类型</th><th>描述</th><th>状态</th><th class="actions">操作</th></tr></thead>
      <tbody>${list.map(c => `<tr>
        <td class="mono small">${esc(c.order_no || '')}</td><td>${esc(c.stall_name || '')}</td>
        <td><span class="tag red">${esc(c.type)}</span></td>
        <td class="small" style="max-width:260px">${esc(c.content || '')}</td>
        <td>${c.status === 'done' ? `<span class="tag gray">已处理</span><div class="small muted">${esc(c.action || '')}</div>` : '<span class="tag orange">待处理</span>'}</td>
        <td class="actions">${c.status === 'done' ? '' : `<button class="btn primary sm" data-a="handleComplaint" data-id="${c.id}">处理</button>`}</td>
      </tr>`).join('') || '<tr><td colspan="6" class="empty">暂无投诉工单</td></tr>'}</tbody></table></div>`;
};

VIEWS['r-reviews'] = async function () {
  const scope = U.reviewScope || '';
  const list = await api('/api/review/reviews' + (scope ? '?scope=' + scope : ''));
  const tabs = [['', '全部评价'], ['appeal', '待处理申诉'], ['hidden', '已屏蔽']];
  const statusTagOf = r => r.appeal_status === 'pending' ? '<span class="tag orange">待处理申诉</span>'
    : r.visible ? '<span class="tag green">显示中</span>' : '<span class="tag gray">已屏蔽</span>';
  return `<div class="page-head"><div><h2>评价管理</h2><p>处理差评申诉、屏蔽恶意或广告评价，屏蔽后档口评分自动重算</p></div></div>
    <div class="tabs">${tabs.map(([k, t]) => `<button class="${scope === k ? 'active' : ''}" data-a="reviewScope" data-k="${k}">${t}</button>`).join('')}</div>
    <div class="card" style="padding:8px 14px"><table class="table">
      <thead><tr><th>订单号</th><th>档口</th><th>用户</th><th>评价</th><th>状态</th><th class="actions">操作</th></tr></thead>
      <tbody>${list.map(r => `<tr>
        <td class="mono small">${esc(r.order_no || '')}</td>
        <td>${esc(r.stall_name || '')}</td>
        <td>${esc(r.user_name || '匿名')}</td>
        <td style="max-width:280px"><span class="stars">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span>
          <div class="small muted">${esc(r.content || '默认好评')}</div>
          ${r.appeal ? `<div class="small" style="color:#c2410c">申诉理由：${esc(r.appeal)}</div>` : ''}</td>
        <td>${statusTagOf(r)}</td>
        <td class="actions">
          ${r.appeal_status === 'pending' ? `<button class="btn primary sm" data-a="reviewAct" data-id="${r.id}" data-op="accept">通过申诉</button>
            <button class="btn ghost sm" data-a="reviewAct" data-id="${r.id}" data-op="reject">驳回申诉</button>` : ''}
          ${r.visible ? `<button class="btn danger sm" data-a="reviewAct" data-id="${r.id}" data-op="hide">屏蔽</button>`
      : `<button class="btn ghost sm" data-a="reviewAct" data-id="${r.id}" data-op="show">恢复显示</button>`}
        </td></tr>`).join('') || '<tr><td colspan="6" class="empty">暂无评价</td></tr>'}</tbody></table></div>`;
};

VIEWS['r-dishes'] = async function () {
  const list = await api('/api/review/dishes');
  return `<div class="page-head"><div><h2>菜品抽检</h2><p>核查价格、图片与过敏原标注是否规范</p></div></div>
    <div class="card" style="padding:8px 14px"><table class="table">
      <thead><tr><th>菜品</th><th>档口</th><th>价格</th><th>过敏原</th><th>库存</th><th>状态</th><th class="actions">操作</th></tr></thead>
      <tbody>${list.map(d => `<tr>
        <td><b>${esc(d.name)}</b><div class="small muted">${esc(d.ingredients || '')}</div></td>
        <td>${esc(d.stall_name)}</td><td>${money(d.price)}</td>
        <td>${esc(d.allergens || '无')}</td><td>${d.remain}/${d.daily_stock}</td>
        <td>${d.on_shelf ? '<span class="tag green">在售</span>' : '<span class="tag gray">已下架</span>'}</td>
        <td class="actions">${d.on_shelf ? `<button class="btn danger sm" data-a="offshelf" data-id="${d.id}">违规下架</button>` : ''}</td>
      </tr>`).join('')}</tbody></table></div>`;
};

VIEWS['r-violations'] = async function () {
  const list = await api('/api/review/violations');
  return `<div class="page-head"><div><h2>违规记录台账</h2><p>所有处罚与处理记录，便于追溯统计</p></div></div>
    <div class="card" style="padding:8px 14px"><table class="table">
      <thead><tr><th>时间</th><th>档口</th><th>类型</th><th>详情</th><th>处理措施</th></tr></thead>
      <tbody>${list.map(v => `<tr><td class="small">${esc(v.created_at)}</td><td>${esc(v.stall_name || '')}</td>
        <td><span class="tag">${esc(v.type)}</span></td><td class="small">${esc(v.detail || '')}</td>
        <td class="small">${esc(v.action || '')}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">暂无违规记录</td></tr>'}</tbody></table></div>`;
};

/* ================================================================ 管理后台 */
VIEWS['a-dash'] = async function () {
  const d = await api('/api/admin/stats');
  const maxHour = Math.max(1, ...d.hours.map(h => h.c));
  const maxHot = Math.max(1, ...d.hot.map(h => h.qty));
  return `<div class="page-head"><div><h2>平台数据看板</h2><p>订单、营业额、热销菜品与高峰时段</p></div>
    <span class="tag green">模拟支付 · 无真实资金</span></div>
    <div class="grid g4">
      <div class="stat"><div class="k">订单总数</div><div class="v">${d.total_orders}<small>单</small></div><div class="d">今日新增 ${d.today_orders} 单</div></div>
      <div class="stat"><div class="k">累计交易额（模拟）</div><div class="v">${money(d.total_amount)}</div><div class="d">今日 ${money(d.today_amount)}</div></div>
      <div class="stat"><div class="k">在营档口 / 学生用户</div><div class="v">${d.stalls}<small>/ ${d.students}</small></div><div class="d">已通过审核档口</div></div>
      <div class="stat"><div class="k">配送准时率</div><div class="v">${d.on_time_rate}<small>%</small></div><div class="d">待处理投诉 ${d.open_complaints} 条</div></div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><h3 style="font-size:15px;margin-bottom:12px">订单状态分布</h3>
        <div class="hbar">${d.status_dist.map(s => {
    const max = Math.max(1, ...d.status_dist.map(x => x.count));
    return `<div class="item"><span>${s.text}</span><span class="track"><i style="width:${Math.round(s.count / max * 100)}%"></i></span><b style="text-align:right">${s.count}</b></div>`;
  }).join('')}</div></div>
      <div class="card"><h3 style="font-size:15px;margin-bottom:6px">高峰时段订单曲线</h3>
        <div class="bars">${d.hours.map(h => `<div class="bar"><i style="height:${Math.max(6, Math.round(h.c / maxHour * 100))}%"></i><span>${h.h}时</span></div>`).join('') || '<div class="small muted">暂无数据</div>'}</div></div>
    </div>
    <div class="card" style="margin-top:16px"><h3 style="font-size:15px;margin-bottom:12px">热销菜品排行</h3>
      <div class="hbar">${d.hot.map(h => `<div class="item"><span>${esc(h.dish_name)}</span>
        <span class="track"><i style="width:${Math.round(h.qty / maxHot * 100)}%"></i></span>
        <b style="text-align:right">${h.qty} 份</b></div>`).join('') || '<div class="small muted">暂无数据</div>'}</div>
    </div>`;
};

VIEWS['a-stalls'] = async function () {
  const [stalls, canteens] = await Promise.all([api('/api/admin/stalls'), api('/api/admin/canteens')]);
  return `<div class="page-head"><div><h2>食堂与档口管理</h2><p>维护食堂列表与档口归属、营业状态</p></div>
    <button class="btn primary" data-a="addCanteen">＋ 新增食堂</button></div>
    <div class="grid g3">${canteens.map(c => `<div class="card">
      <div class="between"><div><b>${esc(c.name)}</b><div class="small muted">${esc(c.location || '')}</div></div>
        <span class="tag ${c.status === 'open' ? 'green' : 'gray'}">${c.status === 'open' ? '开放' : '关闭'}</span></div>
      <div class="row" style="margin-top:10px"><span class="small muted">档口 ${stalls.filter(s => s.canteen_id === c.id).length} 个</span>
      <button class="btn ghost sm" data-a="canteenStatus" data-id="${c.id}" data-v="${c.status === 'open' ? 'closed' : 'open'}">
        ${c.status === 'open' ? '关闭食堂' : '重新开放'}</button></div></div>`).join('')}</div>
    <div class="card" style="margin-top:16px;padding:8px 14px"><table class="table">
      <thead><tr><th>档口</th><th>食堂</th><th>品类</th><th>评分</th><th>状态</th><th>营业</th><th class="actions">操作</th></tr></thead>
      <tbody>${stalls.map(s => `<tr><td><b>${esc(s.name)}</b><div class="small muted">${esc(s.hours || '')}</div></td>
        <td>${esc(s.canteen_name || '')}</td><td>${esc(s.category || '')}</td><td>★ ${Number(s.rating).toFixed(1)}</td>
        <td>${s.status === 'approved' ? '<span class="tag green">正常</span>' : s.status === 'pending' ? '<span class="tag orange">待审核</span>' : s.status === 'suspended' ? '<span class="tag red">已关停</span>' : '<span class="tag red">已驳回</span>'}</td>
        <td>${s.business_open ? '<span class="tag green">营业</span>' : '<span class="tag gray">休息</span>'}</td>
        <td class="actions">${s.status === 'approved' ? `<button class="btn danger sm" data-a="appr" data-id="${s.id}" data-v="0">关停</button>`
      : `<button class="btn primary sm" data-a="appr" data-id="${s.id}" data-v="1">开通</button>`}</td></tr>`).join('')}</tbody></table></div>`;
};

VIEWS['a-cats'] = async function () {
  const cats = await api('/api/admin/categories');
  return `<div class="page-head"><div><h2>分类与标签</h2><p>菜品分类用于学生端筛选</p></div>
    <button class="btn primary" data-a="addCat">＋ 新增分类</button></div>
    <div class="card"><div class="row">${cats.map(c => `<span class="chip">${esc(c.name)}</span>`).join('')}</div>
      <div class="divider"></div>
      <table class="table"><thead><tr><th>ID</th><th>分类名称</th><th>排序</th></tr></thead>
      <tbody>${cats.map(c => `<tr><td>${c.id}</td><td>${esc(c.name)}</td><td>${c.sort}</td></tr>`).join('')}</tbody></table>
      <div class="divider"></div>
      <div class="row"><span class="chip">口味：辣 / 不辣</span><span class="chip">荤素</span>
        <span class="chip">过敏原：花生</span><span class="chip">过敏原：乳制品</span><span class="chip">过敏原：小麦</span></div>
    </div>`;
};

VIEWS['a-users'] = async function () {
  const role = U.userRole || '';
  const list = await api('/api/admin/users' + (role ? '?role=' + role : ''));
  const roles = [['', '全部'], ['student', '学生'], ['merchant', '商家'], ['courier', '配送员'], ['reviewer', '审核员'], ['admin', '管理员']];
  return `<div class="page-head"><div><h2>用户管理</h2><p>共 ${list.length} 个账号，可冻结 / 解封</p></div></div>
    <div class="tabs">${roles.map(([k, t]) => `<button class="${role === k ? 'active' : ''}" data-a="userRole" data-k="${k}">${t}</button>`).join('')}</div>
    <div class="card" style="padding:8px 14px"><table class="table">
      <thead><tr><th>账号</th><th>姓名</th><th>角色</th><th>权限分配</th><th>状态</th><th class="actions">操作</th></tr></thead>
      <tbody>${list.map(u => `<tr><td class="mono small">${esc(u.username)}</td><td>${esc(u.name || '')}</td>
        <td>${roleTag(u.role)}</td>
        <td>${u.id === API.user.id ? '<span class="small muted">当前账号</span>'
      : `<select class="role-select" data-a="setRole" data-id="${u.id}" style="width:auto;padding:6px 8px;font-size:12.5px">
           ${[['student', '学生'], ['merchant', '商家'], ['courier', '配送员'], ['reviewer', '审核员'], ['admin', '管理员']]
      .map(([k, t]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${t}</option>`).join('')}
         </select>`}</td>
        <td>${u.status === 'active' ? '<span class="tag green">正常</span>' : '<span class="tag red">已冻结</span>'}</td>
        <td class="actions">${u.id === API.user.id ? '<span class="small muted">当前账号</span>'
      : `<button class="btn ${u.status === 'active' ? 'danger' : 'primary'} sm" data-a="userStatus" data-id="${u.id}"
           data-v="${u.status === 'active' ? 'frozen' : 'active'}">${u.status === 'active' ? '冻结' : '解封'}</button>`}</td></tr>`).join('')}</tbody></table></div>`;
};

VIEWS['a-setting'] = async function () {
  const s = await api('/api/admin/settings');
  return `<div class="page-head"><div><h2>基础参数配置</h2><p>影响下单、超时取消与配送费计算</p></div></div>
    <div class="card" style="max-width:560px"><div class="stack">
      <label class="small muted">订单自动取消超时（分钟，商家未接单）
        <input id="sAuto" type="number" value="${esc(s.auto_cancel_minutes)}"></label>
      <label class="small muted">配送费（元）<input id="sFee" type="number" step="0.5" value="${esc(s.delivery_fee)}"></label>
      <label class="small muted">预约取餐最小提前量（分钟）<input id="sMin" type="number" value="${esc(s.min_reserve_minutes)}"></label>
      <label class="small muted">单档口单日接单上限<input id="sLimit" type="number" value="${esc(s.stall_accept_limit)}"></label>
      <label class="small muted">评价是否需要人工审核
        <select id="sAudit"><option value="0" ${s.review_need_audit === '0' ? 'selected' : ''}>否（默认）</option>
        <option value="1" ${s.review_need_audit === '1' ? 'selected' : ''}>是</option></select></label>
      <button class="btn primary" data-a="saveAdminSetting">保存参数</button>
    </div></div>`;
};

/* ================================================================ 交互动作 */
const ACTIONS = {
  go(d) { location.hash = '#/' + d.k; },
  viewPic(d) {
    openModal({
      title: '证件照片',
      body: `<img src="${esc(d.src)}" alt="" style="width:100%;border-radius:12px">`,
      foot: `<button class="btn ghost" data-a="closeModal">关闭</button>`,
    });
  },
  closeModal() { closeModal(); },
  refresh() { render(); },

  canteen(d) { U.canteenId = d.id; U.categoryId = ''; render(); },
  cat(d) { U.categoryId = d.id; render(); },
  search() {
    U.keyword = document.getElementById('kw').value.trim();
    U.sort = document.getElementById('sort').value;
    U.onlyOpen = document.getElementById('onlyOpen').checked;
    U.minPrice = document.getElementById('minP')?.value || '';
    U.maxPrice = document.getElementById('maxP')?.value || '';
    U.spicy = document.getElementById('spicySel')?.value || '';
    U.veg = document.getElementById('vegSel')?.value || '';
    U.noAllergen = !!document.getElementById('noAller')?.checked;
    render();
  },
  resetFilter() {
    U.keyword = ''; U.sort = ''; U.onlyOpen = false; U.minPrice = ''; U.maxPrice = '';
    U.spicy = ''; U.veg = ''; U.noAllergen = false; U.categoryId = ''; U.canteenId = '';
    render();
  },
  stall(d) { location.hash = '#/stall/' + d.id; },

  async dish(d) {
    const x = await api('/api/dishes/' + d.id);
    showDishModal(x);
  },

  async qty(d) {
    try { await api('/api/cart/' + d.id, 'PUT', { qty: Number(d.v) }); render(); refreshBadge(); }
    catch (e) { toast(e.message, true); }
  },
  async delCart(d) {
    try { await api('/api/cart/' + d.id, 'DELETE'); render(); refreshBadge(); toast('已删除'); }
    catch (e) { toast(e.message, true); }
  },
  selAll() {
    const box = document.querySelector('[data-a="selAll"]');
    document.querySelectorAll('.cart-check').forEach(c => c.checked = !!box.checked);
  },
  async delSelected() {
    const ids = [...document.querySelectorAll('.cart-check:checked')].map(c => Number(c.value));
    if (!ids.length) return toast('请先勾选要删除的商品', true);
    try {
      await api('/api/cart/batch-delete', 'POST', { ids });
      toast(`已删除 ${ids.length} 项`);
      await refreshBadge();
      render();
    } catch (e) { toast(e.message, true); }
  },

  async submitOrder() {
    const pt = document.querySelector('input[name=pt]:checked').value;
    const reserve = document.getElementById('reserve').value;
    const body = {
      pickup_type: pt,
      dorm: pt === 'delivery' ? document.getElementById('dorm').value.trim() : '',
      reserve_time: reserve ? reserve.replace('T', ' ') : '',
      remark: document.getElementById('remark').value.trim(),
    };
    if (pt === 'delivery' && !body.dorm) return toast('请填写宿舍楼栋', true);
    try {
      const o = await api('/api/orders', 'POST', body);
      openModal({
        title: '模拟支付',
        body: `<div class="small muted">订单已创建，请选择模拟支付结果（本项目不接入真实资金通道）</div>
          <div class="between" style="padding:14px;background:#f7faf8;border-radius:12px">
            <span>应付金额</span><b class="price" style="font-size:20px">${money(o.amount)}</b></div>
          <div class="small muted">订单号 ${esc(o.order_no)}</div>`,
        foot: `<button class="btn danger" data-a="payOrder" data-id="${o.order_id}" data-v="fail">模拟支付失败</button>
               <button class="btn primary" data-a="payOrder" data-id="${o.order_id}" data-v="success">模拟支付成功</button>`,
      });
    } catch (e) { toast(e.message, true); }
  },

  async payOrder(d) {
    try {
      const r = await api(`/api/orders/${d.id}/pay`, 'POST', { result: d.v });
      closeModal();
      if (r.paid) toast('支付成功，出餐号 ' + r.pickup_code);
      else toast('模拟支付失败，库存已释放', true);
      await refreshBadge();
      U.orderTab = 'ALL';
      location.hash = '#/orders';
      setTimeout(render, 60);
    } catch (e) { toast(e.message, true); }
  },

  orderTab(d) { U.orderTab = d.k; render(); },
  reviewScope(d) { U.reviewScope = d.k; render(); },
  userRole(d) { U.userRole = d.k; render(); },

  async reviewAct(d) {
    const tips = {
      accept: '通过申诉后该评价将被屏蔽，档口评分重新计算，确认？',
      reject: '驳回申诉后评价保持显示，确认？',
      hide: '确认屏蔽该条评价？',
      show: '确认恢复显示该条评价？',
    };
    if (typeof confirm === 'function' && !confirm(tips[d.op] || '确认执行？')) return;
    try {
      await api(`/api/review/reviews/${d.id}/action`, 'POST', { action: d.op });
      toast('操作成功');
      render();
    } catch (e) { toast(e.message, true); }
  },
  async setRole(sel) {
    const role = sel.value;
    try {
      await api(`/api/admin/users/${sel.dataset.id}/role`, 'POST', { role });
      toast('角色权限已更新');
      render();
    } catch (e) { toast(e.message, true); render(); }
  },

  async orderAct(d) {
    const op = d.op;
    if (op === 'review') { openReview(d.id); return; }
    if (op === 'complaint') { openComplaint(d.id); return; }
    if (op === 'exception') { openException(d.id); return; }
    if (op === 'again') { return reorder(d.id); }
    if (op === 'completed') {
      openModal({
        title: '确认送达',
        body: `<div class="small muted">送达宿舍楼取餐点后上传送达照片，作为配送凭证。</div>
          <div class="upload-box" data-a="pickProof">
            <div class="preview" id="proofPrev">🛵</div>
            <div><b style="font-size:13px">点击上传送达照片</b>
              <div class="hint">PNG / JPG / WEBP，不超过 2MB</div></div>
          </div>
          <input type="hidden" id="proofUrl">`,
        foot: `<button class="btn ghost" data-a="closeModal">取消</button>
               <button class="btn primary" data-a="doProof" data-id="${d.id}">确认送达</button>`,
      });
      return;
    }
    if (op === 'reject') {
      openModal({
        title: '拒单原因',
        body: `<label class="small muted">请填写拒单原因<textarea id="rejReason">菜品售罄，建议退款</textarea></label>`,
        foot: `<button class="btn ghost" data-a="closeModal">取消</button>
               <button class="btn danger" data-a="doAct" data-id="${d.id}" data-op="reject">确认拒单</button>`,
      });
      return;
    }
    try {
      await api(`/api/orders/${d.id}/action`, 'POST', { action: op });
      toast('操作成功');
      render();
    } catch (e) { toast(e.message, true); }
  },

  async doAct(d) {
    const reason = document.getElementById('rejReason')?.value || '';
    try {
      await api(`/api/orders/${d.id}/action`, 'POST', { action: d.op, reason });
      closeModal(); toast('已拒单'); render();
    } catch (e) { toast(e.message, true); }
  },

  pickProof() {
    pickImage(url => {
      const inp = document.getElementById('proofUrl');
      if (inp) inp.value = url;
      const prev = document.getElementById('proofPrev');
      if (prev) prev.innerHTML = `<img src="${url}" alt="">`;
    });
  },
  async doProof(d) {
    const proof = document.getElementById('proofUrl')?.value || '';
    if (!proof) return toast('请先上传送达照片', true);
    try {
      await api(`/api/orders/${d.id}/action`, 'POST', { action: 'completed', proof });
      closeModal(); toast('已确认送达'); render();
    } catch (e) { toast(e.message, true); }
  },

  async favStall(d) {
    try {
      const r = await api('/api/favorites', 'POST', { type: 'stall', target_id: Number(d.id) });
      toast(r.fav ? '已收藏档口' : '已取消收藏');
    } catch (e) { toast(e.message, true); }
  },

  async saveProfile() {
    try {
      await api('/api/profile', 'POST', {
        name: document.getElementById('pName').value.trim(),
        phone: document.getElementById('pPhone').value.trim(),
        dorm: document.getElementById('pDorm').value.trim(),
        avatar: API.user.avatar || '',
      });
      toast('资料已保存');
      await boot();
    } catch (e) { toast(e.message, true); }
  },

  pickAvatar() {
    pickImage(async url => {
      try {
        await api('/api/profile', 'POST', { avatar: url });
        await boot();
        toast('头像已更新');
      } catch (e) { toast(e.message, true); }
    });
  },
  async clearAvatar() {
    try {
      await api('/api/profile', 'POST', { avatar: '' });
      await boot();
      toast('已移除头像');
    } catch (e) { toast(e.message, true); }
  },

  async changePwd() {
    try {
      await api('/api/password', 'POST', {
        old: document.getElementById('pwOld').value, new: document.getElementById('pwNew').value,
      });
      toast('密码已修改');
    } catch (e) { toast(e.message, true); }
  },

  addDish() { showDishForm(null); },
  async editDish(d) {
    const list = await api('/api/merchant/dishes');
    showDishForm(list.find(x => x.id == d.id));
  },
  async soldout(d) {
    try { await api(`/api/merchant/dishes/${d.id}/soldout`, 'POST'); toast('已设为今日售罄'); render(); }
    catch (e) { toast(e.message, true); }
  },
  async toggleDish(d) {
    try {
      const list = await api('/api/merchant/dishes');
      const dish = list.find(x => x.id == d.id);
      await api('/api/merchant/dishes/' + d.id, 'PUT', {
        name: dish.name, category_id: dish.category_id, price: dish.price,
        ingredients: dish.ingredients, allergens: dish.allergens, daily_stock: dish.daily_stock,
        spec_options: dish.spec_options, on_shelf: d.v === '1',
      });
      toast(d.v === '1' ? '已上架' : '已下架'); render();
    } catch (e) { toast(e.message, true); }
  },

  appeal(d) {
    openModal({
      title: '差评申诉',
      body: `<div class="small muted">申诉将由后勤审核员复核，核实无误后可屏蔽该评价并重算档口评分。</div>
        <label class="small muted">申诉理由<textarea id="apReason" placeholder="如：该评价与订单实际内容不符 / 用户评价的是其他档口"></textarea></label>`,
      foot: `<button class="btn ghost" data-a="closeModal">取消</button>
             <button class="btn primary" data-a="doAppeal" data-id="${d.id}">提交申诉</button>`,
    });
  },
  async doAppeal(d) {
    try {
      await api(`/api/merchant/reviews/${d.id}/appeal`, 'POST', {
        reason: document.getElementById('apReason').value.trim(),
      });
      closeModal(); toast('申诉已提交，等待后勤处理'); render();
    } catch (e) { toast(e.message, true); }
  },

  async saveSetting() {
    try {
      await api('/api/merchant/settings', 'POST', {
        business_open: document.getElementById('openSw').checked,
        auto_accept: document.getElementById('autoSw').checked,
        hours: document.getElementById('hours').value.trim(),
        daily_limit: Number(document.getElementById('limit').value),
      });
      toast('设置已保存'); render();
    } catch (e) { toast(e.message, true); }
  },

  async submitApply() {
    try {
      await api('/api/merchant/apply', 'POST', {
        name: document.getElementById('aName').value.trim(),
        canteen_id: Number(document.getElementById('aCanteen').value),
        category: document.getElementById('aCat').value.trim(),
        license: document.getElementById('aLicense').value.trim(),
        health_cert: document.getElementById('aHealth').value.trim(),
        license_img: document.getElementById('aLicenseImg').value,
        health_cert_img: document.getElementById('aHealthImg').value,
        hours: document.getElementById('aHours').value.trim(),
      });
      toast('已提交，等待后勤审核'); render();
    } catch (e) { toast(e.message, true); }
  },
  pickLicense() {
    pickImage(url => {
      document.getElementById('aLicenseImg').value = url;
      document.getElementById('licPrev').innerHTML = `<img src="${url}" alt="">`;
    });
  },
  pickHealth() {
    pickImage(url => {
      document.getElementById('aHealthImg').value = url;
      document.getElementById('heaPrev').innerHTML = `<img src="${url}" alt="">`;
    });
  },

  async appr(d) {
    const approve = d.v === '1';
    if (!approve) {
      openModal({
        title: '驳回 / 关停原因',
        body: `<label class="small muted">请填写原因<textarea id="apprReason">资质材料不完整，请补充食品经营许可证</textarea></label>`,
        foot: `<button class="btn ghost" data-a="closeModal">取消</button>
               <button class="btn danger" data-a="doAppr" data-id="${d.id}">确认</button>`,
      });
      return;
    }
    try { await api(`/api/review/applications/${d.id}/decide`, 'POST', { approve: true }); toast('已通过审核'); render(); }
    catch (e) { toast(e.message, true); }
  },
  async doAppr(d) {
    try {
      await api(`/api/review/applications/${d.id}/decide`, 'POST', {
        approve: false, reason: document.getElementById('apprReason').value.trim(),
      });
      closeModal(); toast('已处理'); render();
    } catch (e) { toast(e.message, true); }
  },

  handleComplaint(d) {
    openModal({
      title: '处理投诉工单',
      body: `<label class="small muted">处理结果<textarea id="cpResult">经核实，情况属实，已提醒档口整改并加强出餐核对。</textarea></label>
        <label class="small muted">处理措施<select id="cpAction">
          <option>提醒整改</option><option>警告</option><option>暂停营业</option><option>下架档口</option></select></label>`,
      foot: `<button class="btn ghost" data-a="closeModal">取消</button>
             <button class="btn primary" data-a="doComplaint" data-id="${d.id}">提交处理</button>`,
    });
  },
  async doComplaint(d) {
    try {
      await api(`/api/review/complaints/${d.id}/handle`, 'POST', {
        result: document.getElementById('cpResult').value.trim(),
        action: document.getElementById('cpAction').value,
      });
      closeModal(); toast('工单已处理'); render();
    } catch (e) { toast(e.message, true); }
  },

  async offshelf(d) {
    try { await api(`/api/review/dishes/${d.id}/offshelf`, 'POST'); toast('已下架并记入台账'); render(); }
    catch (e) { toast(e.message, true); }
  },

  addCanteen() {
    openModal({
      title: '新增食堂',
      body: `<div class="stack">
        <label class="small muted">食堂名称<input id="cName" placeholder="如 第三食堂"></label>
        <label class="small muted">位置<input id="cLoc" placeholder="如 生活区 E 栋一层"></label></div>`,
      foot: `<button class="btn ghost" data-a="closeModal">取消</button>
             <button class="btn primary" data-a="doAddCanteen">保存</button>`,
    });
  },
  async doAddCanteen() {
    try {
      await api('/api/admin/canteens', 'POST', {
        name: document.getElementById('cName').value.trim(),
        location: document.getElementById('cLoc').value.trim(),
      });
      closeModal(); toast('已新增'); render();
    } catch (e) { toast(e.message, true); }
  },
  async canteenStatus(d) {
    try { await api(`/api/admin/canteens/${d.id}/status`, 'POST', { status: d.v }); toast('已更新'); render(); }
    catch (e) { toast(e.message, true); }
  },
  addCat() {
    openModal({
      title: '新增分类',
      body: `<label class="small muted">分类名称<input id="catName" placeholder="如 烧烤"></label>`,
      foot: `<button class="btn ghost" data-a="closeModal">取消</button>
             <button class="btn primary" data-a="doAddCat">保存</button>`,
    });
  },
  async doAddCat() {
    try {
      await api('/api/admin/categories', 'POST', { name: document.getElementById('catName').value.trim() });
      closeModal(); toast('已新增'); API.meta = await api('/api/meta'); render();
    } catch (e) { toast(e.message, true); }
  },
  async userStatus(d) {
    try { await api(`/api/admin/users/${d.id}/status`, 'POST', { status: d.v }); toast('已更新'); render(); }
    catch (e) { toast(e.message, true); }
  },
  async saveAdminSetting() {
    try {
      await api('/api/admin/settings', 'POST', {
        auto_cancel_minutes: document.getElementById('sAuto').value,
        delivery_fee: document.getElementById('sFee').value,
        min_reserve_minutes: document.getElementById('sMin').value,
        stall_accept_limit: document.getElementById('sLimit').value,
        review_need_audit: document.getElementById('sAudit').value,
      });
      API.meta = await api('/api/meta');
      toast('参数已保存');
    } catch (e) { toast(e.message, true); }
  },
};

/* ---------------- 菜品详情弹窗 ---------------- */
function showDishModal(x) {
  const groups = x.spec_options || {};
  const groupNames = Object.keys(groups);
  const sel = {};
  groupNames.forEach(g => { sel[g] = groups[g][0].name; });
  let qty = 1;
  const delta = () => groupNames.reduce((s, g) => {
    const o = groups[g].find(o => o.name === sel[g]);
    return s + (o ? o.delta || 0 : 0);
  }, 0);
  const renderBody = () => `
    <div class="row" style="gap:14px">
      <div class="dish-thumb" style="width:96px;height:96px;border-radius:16px;font-size:44px;flex:none;overflow:hidden">${picTag(x.image)}</div>
      <div>
        <h3 style="font-size:17px">${esc(x.name)}</h3>
        <div class="small muted" style="margin-top:4px">${esc(x.stall.name)} · 月售 ${x.sales_total} · <span class="stars">★ ${Number(x.rating).toFixed(1)}</span></div>
        <div class="price" style="margin-top:8px;font-size:19px">${money(x.price + delta())}</div>
      </div>
    </div>
    <div class="divider"></div>
    ${groupNames.map(g => `<div class="spec-group"><div class="label">${esc(g)}</div>
      <div class="spec-opts">${groups[g].map(o => `<button class="spec-opt ${sel[g] === o.name ? 'active' : ''}"
        data-a="pickSpec" data-g="${esc(g)}" data-n="${esc(o.name)}">${esc(o.name)}${o.delta ? ` +${o.delta}元` : ''}</button>`).join('')}</div></div>`).join('')}
    <dl class="kv" style="margin-top:4px">
      <dt>主要食材</dt><dd>${esc(x.ingredients || '—')}</dd>
      <dt>过敏原提示</dt><dd>${x.allergens && x.allergens !== '无' ? `<span class="tag red">${esc(x.allergens)}</span>` : '无'}</dd>
      <dt>今日库存</dt><dd>剩余 ${x.remain} 份</dd>
      <dt>预计出餐</dt><dd>约 10-15 分钟</dd>
    </dl>
    <div class="between" style="margin-top:8px">
      <div class="qty"><button data-a="mQty" data-v="-1">−</button><span id="mQty">${qty}</span><button data-a="mQty" data-v="1">+</button></div>
      <button class="btn primary" data-a="addCart" data-id="${x.id}">加入购物车 ${money((x.price + delta()) * qty)}</button>
    </div>`;
  window.__dishCtx = { x, sel, groups, groupNames, getQty: () => qty, setQty: v => qty = v, delta, renderBody };
  openModal({
    title: '菜品详情',
    body: `<div id="dishBody">${renderBody()}</div>`,
    foot: `<button class="btn ghost" data-a="closeModal">关闭</button>`,
  });
  // 局部刷新，避免关闭弹窗
  window.__rerenderDish = () => {
    const b = document.getElementById('dishBody');
    if (b) b.innerHTML = renderBody();
  };
}

ACTIONS.pickSpec = function (d) {
  const c = window.__dishCtx;
  if (!c) return;
  c.sel[d.g] = d.n;
  window.__rerenderDish();
};
ACTIONS.mQty = function (d) {
  const c = window.__dishCtx;
  if (!c) return;
  c.setQty(Math.max(1, Math.min(20, c.getQty() + Number(d.v))));
  window.__rerenderDish();
};
ACTIONS.addCart = async function (d) {
  const c = window.__dishCtx;
  if (!c) return;
  if (API.user?.role !== 'student') return toast('请使用学生账号点餐', true);
  const spec = c.groupNames.map(g => c.sel[g]).join('/');
  try {
    await api('/api/cart', 'POST', { dish_id: Number(d.id), qty: c.getQty(), spec });
    toast('已加入购物车');
    closeModal();
    await refreshBadge();
    if (currentKey() === 'cart') render();
  } catch (e) { toast(e.message, true); }
};

/* ---------------- 评价 / 投诉 / 异常 ---------------- */
function openReview(orderId) {
  let stars = 5;
  const draw = () => `<div class="row" style="gap:6px;font-size:26px;color:#f59e0b;cursor:pointer">
    ${[1, 2, 3, 4, 5].map(i => `<span data-a="setStar" data-v="${i}">${i <= stars ? '★' : '☆'}</span>`).join('')}</div>`;
  openModal({
    title: '订单评价',
    body: `<div id="starBox">${draw()}</div>
      <label class="small muted">评价内容<textarea id="rvContent" placeholder="说说菜品口味、出餐速度、包装等"></textarea></label>`,
    foot: `<button class="btn ghost" data-a="closeModal">取消</button>
           <button class="btn primary" data-a="doReview" data-id="${orderId}">提交评价</button>`,
  });
  window.__setStar = v => { stars = v; document.getElementById('starBox').innerHTML = draw(); };
  window.__getStar = () => stars;
}
ACTIONS.setStar = d => window.__setStar(Number(d.v));
ACTIONS.doReview = async d => {
  try {
    await api(`/api/orders/${d.id}/review`, 'POST', {
      stars: window.__getStar(), content: document.getElementById('rvContent').value.trim(),
    });
    closeModal(); toast('评价成功'); render();
  } catch (e) { toast(e.message, true); }
};

function openComplaint(orderId) {
  openModal({
    title: '提交投诉',
    body: `<label class="small muted">投诉类型<select id="cpType">
        <option>菜品质量</option><option>缺斤少两</option><option>超时未出餐</option>
        <option>配送服务</option><option>其他</option></select></label>
      <label class="small muted">问题描述<textarea id="cpContent" placeholder="请描述具体情况，便于后勤核实"></textarea></label>
      <div class="small muted">凭证照片（选填）</div>
      <div class="upload-box" data-a="pickEvidence">
        <div class="preview" id="evPrev">📷</div>
        <div><b style="font-size:13px">点击上传凭证照片</b>
          <div class="hint">菜品问题、异物等可拍照，PNG / JPG，不超过 2MB</div></div>
      </div>
      <input type="hidden" id="cpEvidence">`,
    foot: `<button class="btn ghost" data-a="closeModal">取消</button>
           <button class="btn primary" data-a="doComplaintNew" data-id="${orderId}">提交投诉</button>`,
  });
}
ACTIONS.pickEvidence = function () {
  pickImage(url => {
    const inp = document.getElementById('cpEvidence');
    if (inp) inp.value = url;
    const prev = document.getElementById('evPrev');
    if (prev) prev.innerHTML = `<img src="${url}" alt="">`;
  });
};

ACTIONS.doComplaintNew = async d => {
  try {
    await api(`/api/orders/${d.id}/complaint`, 'POST', {
      type: document.getElementById('cpType').value,
      content: document.getElementById('cpContent').value.trim(),
      evidence: document.getElementById('cpEvidence').value.trim(),
    });
    closeModal(); toast('投诉已提交，后勤将尽快处理'); U.orderTab = 'ALL'; render();
  } catch (e) { toast(e.message, true); }
};

function openException(orderId) {
  openModal({
    title: '配送异常上报',
    body: `<label class="small muted">异常类型<select id="exType">
        <option>餐品破损</option><option>联系不上用户</option><option>宿舍楼禁入</option><option>其他</option></select></label>
      <label class="small muted">情况说明<textarea id="exDesc" placeholder="请说明现场情况"></textarea></label>`,
    foot: `<button class="btn ghost" data-a="closeModal">取消</button>
           <button class="btn primary" data-a="doException" data-id="${orderId}">提交上报</button>`,
  });
}
ACTIONS.doException = async d => {
  try {
    await api('/api/courier/exception', 'POST', {
      order_id: Number(d.id),
      type: document.getElementById('exType').value,
      desc: document.getElementById('exDesc').value.trim(),
    });
    closeModal(); toast('已上报，转人工处理');
  } catch (e) { toast(e.message, true); }
};

async function reorder(orderId) {
  try {
    const o = await api('/api/orders/' + orderId);
    for (const it of o.items) {
      await api('/api/cart', 'POST', { dish_id: it.dish_id, qty: it.qty, spec: it.spec });
    }
    toast('已加入购物车');
    await refreshBadge();
    location.hash = '#/cart';
    setTimeout(render, 60);
  } catch (e) { toast(e.message, true); }
}

/* ---------------- 菜品新增 / 编辑（商家） ---------------- */
function specsToText(sp) {
  return Object.entries(sp || {}).map(([g, opts]) =>
    g + ':' + opts.map(o => o.name + (o.delta ? '+' + o.delta : '')).join('/')).join(';');
}
function textToSpecs(t) {
  const out = {};
  t.split(/[;；]/).forEach(part => {
    const [g, opts] = part.split(/[:：]/);
    if (!g || !opts) return;
    out[g.trim()] = opts.split(/[\/／]/).map(s => {
      const m = s.trim().match(/^(.*?)(?:\+(\d+(?:\.\d+)?))?$/);
      return { name: (m[1] || '').trim(), delta: m[2] ? Number(m[2]) : 0 };
    }).filter(o => o.name);
  });
  return out;
}

function showDishForm(d) {
  const cats = API.meta.categories;
  const isEdit = !!d;
  openModal({
    title: isEdit ? '编辑菜品' : '新增菜品',
    wide: true,
    body: `<div class="grid g2" style="gap:12px">
      <label class="small muted">菜品名称<input id="dName" value="${esc(d?.name || '')}"></label>
      <label class="small muted">分类<select id="dCat">${cats.map(c => `<option value="${c.id}" ${d && d.category_id == c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="small muted">价格（元）<input id="dPrice" type="number" step="0.5" value="${d?.price ?? ''}"></label>
      <label class="small muted">每日可售份数<input id="dStock" type="number" value="${d?.daily_stock ?? 50}"></label>
      <label class="small muted">过敏原<input id="dAller" value="${esc(d?.allergens || '无')}" placeholder="无 / 花生 / 乳制品"></label>
      <div class="small muted">口味与荤素（用于学生端筛选）
        <div class="row" style="margin-top:8px">
          <label class="row small" style="gap:6px"><input type="checkbox" id="dSpicy" style="width:auto" ${d?.spicy ? 'checked' : ''}>辣味</label>
          <label class="row small" style="gap:6px"><input type="checkbox" id="dVeg" style="width:auto" ${d?.is_veg ? 'checked' : ''}>素菜</label>
        </div>
      </div>
    </div>
    <div>
      <div class="small muted" style="margin-bottom:6px">菜品图片</div>
      <div class="upload-box" data-a="pickDishImage">
        <div class="preview" id="dImgPrev">${d?.image && isPic(d.image) ? `<img src="${esc(d.image)}" alt="">` : esc(d?.image || '🍽️')}</div>
        <div><b style="font-size:13px">点击上传菜品图片</b>
          <div class="hint">支持 PNG / JPG / WEBP，不超过 2MB；不传则保留图标</div></div>
      </div>
      <input type="hidden" id="dImg" value="${esc(d?.image || '')}">
    </div>
    <label class="small muted">主要食材<input id="dIng" value="${esc(d?.ingredients || '')}" placeholder="鸡腿肉、花生、干辣椒"></label>
    <label class="small muted">规格设置（格式：组名:选项+加价/选项;组名:选项）
      <input id="dSpec" value="${esc(specsToText(d?.spec_options || {}))}" placeholder="份量:大份+6/小份;辣度:不辣/微辣/中辣"></label>
    <div class="small muted">示例：份量:大份+6/小份;辣度:不辣/微辣/中辣，不填表示无规格。</div>`,
    foot: `<button class="btn ghost" data-a="closeModal">取消</button>
      <button class="btn primary" data-a="saveDish" data-id="${isEdit ? d.id : ''}">${isEdit ? '保存修改' : '创建菜品'}</button>`,
  });
}

ACTIONS.pickDishImage = function () {
  pickImage(url => {
    const inp = document.getElementById('dImg');
    if (inp) inp.value = url;
    const prev = document.getElementById('dImgPrev');
    if (prev) prev.innerHTML = `<img src="${url}" alt="">`;
  });
};

ACTIONS.saveDish = async d => {
  const body = {
    name: document.getElementById('dName').value.trim(),
    image: document.getElementById('dImg').value.trim() || '🍽️',
    category_id: Number(document.getElementById('dCat').value),
    price: Number(document.getElementById('dPrice').value),
    daily_stock: Number(document.getElementById('dStock').value),
    allergens: document.getElementById('dAller').value.trim(),
    ingredients: document.getElementById('dIng').value.trim(),
    spec_options: textToSpecs(document.getElementById('dSpec').value),
    spicy: document.getElementById('dSpicy').checked,
    is_veg: document.getElementById('dVeg').checked,
    on_shelf: true,
  };
  if (!body.name) return toast('请填写菜品名称', true);
  if (!body.price || body.price <= 0) return toast('请填写正确的价格', true);
  try {
    if (d.id) await api('/api/merchant/dishes/' + d.id, 'PUT', body);
    else await api('/api/merchant/dishes', 'POST', body);
    closeModal(); toast('已保存'); render();
  } catch (e) { toast(e.message, true); }
};

/* ---------------- 全局事件绑定 ---------------- */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-a]');
  if (t) {
    const fn = ACTIONS[t.dataset.a];
    if (fn) { e.preventDefault(); fn(t.dataset, t, e); return; }
  }
  if (e.target.dataset.close && e.target.dataset.close === '1') closeModal();
});
document.addEventListener('change', e => {
  const roleSel = e.target.closest('[data-a="setRole"]');
  if (roleSel) {
    if (typeof confirm === 'function' && !confirm(`确认把「${roleSel.closest('tr').children[0].innerText}」的权限改为该角色？`)) {
      render(); return;
    }
    ACTIONS.setRole(roleSel);
    return;
  }
  if (e.target.name === 'pt') {
    const isDelivery = e.target.value === 'delivery';
    const box = document.getElementById('deliveryBox');
    if (box) box.style.display = isDelivery ? '' : 'none';
    const fee = isDelivery ? Number(API.meta.settings.delivery_fee) : 0;
    const feeLine = document.getElementById('feeLine');
    const totalLine = document.getElementById('totalLine');
    if (feeLine) feeLine.textContent = money(fee);
    if (totalLine) totalLine.textContent = money((window.__cartTotal || 0) + fee);
  }
});
document.addEventListener('keydown', e => {  if (e.key === 'Enter' && document.getElementById('kw') === document.activeElement) {
    ACTIONS.search();
  }
  if (e.key === 'Escape') closeModal();
});

document.getElementById('bell').addEventListener('click', () => {
  const role = API.user?.role;
  if (role === 'student') go('notices');
  else openModal({
    title: '消息中心',
    body: '<div id="bellBody" class="small muted">加载中…</div>',
  }) || loadBell();
});
async function loadBell() {
  try {
    const d = await api('/api/notifications');
    await api('/api/notifications/read', 'POST');
    const box = document.getElementById('bellBody');
    if (box) {
      box.innerHTML = d.items.length ? d.items.map(n => `<div style="padding:9px 0;border-bottom:1px solid #f2f6f3">
        <b class="small">${esc(n.title)}</b><div class="small muted">${esc(n.content)}</div>
        <div class="small muted">${shortTime(n.created_at)}</div></div>`).join('') : '<div class="empty">暂无消息</div>';
    }
    refreshBadge();
  } catch (e) { /* 忽略 */ }
}
document.getElementById('cartBtn').addEventListener('click', () => { if (API.user?.role === 'student') go('cart'); });
document.getElementById('logout').addEventListener('click', () => logout());

document.getElementById('loginTabs').addEventListener('click', e => {
  const b = e.target.closest('[data-mode]');
  if (!b) return;
  document.querySelectorAll('#loginTabs .tab').forEach(x => x.classList.remove('active'));
  b.classList.add('active');
  document.getElementById('loginForm').classList.toggle('hidden', b.dataset.mode !== 'login');
  document.getElementById('regForm').classList.toggle('hidden', b.dataset.mode !== 'reg');
});
document.querySelectorAll('.demo-list button').forEach(b => {
  b.addEventListener('click', () => {
    document.querySelector('[name=username]').value = b.dataset.u;
    document.querySelector('[name=password]').value = '123456';
  });
});
document.getElementById('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  try { await doLogin(f.username.value.trim(), f.password.value); toast('登录成功，欢迎回来'); }
  catch (err) { toast(err.message, true); }
});
document.getElementById('regForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  try {
    await api('/api/register', 'POST', {
      username: f.username.value.trim(), password: f.password.value,
      name: f.name.value.trim(), student_no: f.student_no.value.trim(), dorm: f.dorm.value.trim(),
    });
    await doLogin(f.username.value.trim(), f.password.value);
    toast('注册成功');
  } catch (err) { toast(err.message, true); }
});

window.addEventListener('hashchange', () => {
  closeModal();
  if (!location.hash.startsWith('#/stall')) { /* 保持筛选状态 */ }
  render();
});

/* ---------------- 启动 ---------------- */
(async function init() {
  if (API.token) await boot(false);
  if (!location.hash) location.hash = '#/home';
})();
