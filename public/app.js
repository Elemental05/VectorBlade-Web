/* ============================================================
   VectorBlade — спільний JS
   ============================================================ */

// API на тому ж сервері, що й сайт — тому відносний шлях
const API = '';

// ---------- сесія (хто залогінений) ----------
function getUser() {
    return localStorage.getItem('vb_user');
}
function setUser(name) {
    localStorage.setItem('vb_user', name);
}
function logout() {
    localStorage.removeItem('vb_user');
    location.href = 'login.html';
}

// ---------- хелпери запитів ----------
async function apiGet(path) {
    const r = await fetch(API + path);
    if (!r.ok) throw new Error('request failed');
    return r.json();
}
async function apiPost(path, body) {
    const r = await fetch(API + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
    return r.json();
}

// ---------- формат чисел (1 234) ----------
function fmt(n) {
    return Number(n).toLocaleString('uk-UA');
}

// ---------- навбар ----------
function renderNav(active) {
    const user = getUser();
    const who = user
        ? `<span class="who">Гравець: <b>${escapeHtml(user)}</b></span>
           <a href="#" onclick="logout();return false;">Вийти</a>`
        : `<a href="login.html" class="${active==='login'?'active':''}">Увійти</a>`;

    return `
    <nav>
        <a href="index.html" class="brand">
            <span class="mark"></span>
            Vector<b>Blade</b>
        </a>
        <a href="index.html" class="${active==='home'?'active':''}">Головна</a>
        <a href="shop.html" class="${active==='shop'?'active':''}">Магазин</a>
        <span class="spacer"></span>
        ${who}
    </nav>`;
}

// ---------- захист від XSS у нікнеймах ----------
function escapeHtml(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}