/* 教师端隐私：任何界面都不显示用户名 / 真实姓名 */
(function () {
  var SUPABASE_URL = 'https://htufjnhmowvfocwukrft.supabase.co';
  var ANON_KEY = 'sb_publishable_X5i03Y12PA5L71QARR9TIw_6FOlJpVr';
  var GET_USER_URL = SUPABASE_URL + '/functions/v1/get_user';

  function safeGet(k) {
    try { return localStorage.getItem(k) || sessionStorage.getItem(k); } catch (e) { return null; }
  }
  function safeSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }
  function tokenLevel(token) {
    try {
      var body = String(token || '').split('.')[0];
      if (!body) return '';
      var pad = body.length % 4 === 2 ? '==' : body.length % 4 === 3 ? '=' : '';
      var bin = atob(body.replace(/-/g, '+').replace(/_/g, '/') + pad);
      var bytes = Uint8Array.from(bin, function (c) { return c.charCodeAt(0); });
      var payload = JSON.parse(new TextDecoder().decode(bytes));
      return payload.level || '';
    } catch (e) { return ''; }
  }

  var token = safeGet('token') || '';
  var level = tokenLevel(token) || safeGet('userLevelCache') || '';
  var isTeacher = level === 'teacher';
  var MASK = '（已隐藏）';
  var COMPOSITE = /^.{1,32}_0.{1,32}0_$/;
  var observer = null;

  // 初始 CSS 兜底：页面脚本先渲染用户名时也立即隐藏，待 DOMContentLoaded 替换为「（已隐藏）」
  var guard = document.createElement('style');
  guard.id = 'teacher-privacy-guard';
  guard.textContent =
    'html[data-teacher-privacy="on"] #displayName,' +
    'html[data-teacher-privacy="on"] #topbarName,' +
    'html[data-teacher-privacy="on"] #currentUser,' +
    'html[data-teacher-privacy="on"] .notice-author,' +
    'html[data-teacher-privacy="on"] .student-name,' +
    'html[data-teacher-privacy="on"] .username-edit,' +
    'html[data-teacher-privacy="on"] #tableBody td:first-child { visibility: hidden !important; }';
  document.head.appendChild(guard);

  function setText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  function scrub(root) {
    if (!isTeacher) return;
    var scope = root || document;
    if (scope === document && !document.body) return;

    setText(document.getElementById('displayName'), '教师');
    setText(document.getElementById('topbarName'), '用户主页');
    setText(document.getElementById('currentUser'), MASK);

    var els = scope.querySelectorAll ? scope.querySelectorAll('.notice-author, .student-name, .username-edit') : [];
    Array.prototype.forEach.call(els, function (el) {
      if (el.classList.contains('notice-author')) {
        // 保留装饰圆点与 ADMIN 徽章，只替换文本节点
        Array.prototype.slice.call(el.childNodes).forEach(function (cn) {
          if (cn.nodeType === 3 && cn.nodeValue && cn.nodeValue.trim()) cn.nodeValue = ' ' + MASK + ' ';
        });
      } else {
        setText(el, MASK);
      }
    });

    // 清除修改资料页预填的登录名和真实姓名
    ['newLogin', 'newReal'].forEach(function (id) {
      var inp = document.getElementById(id);
      if (inp && inp.value) inp.value = '';
    });

    // 兜底：任意文本节点中出现的拼接主键
    var tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, null);
    var t;
    while ((t = tw.nextNode())) {
      if (!t.nodeValue) continue;
      if (t.parentElement && /^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(t.parentElement.tagName)) continue;
      if (COMPOSITE.test(t.nodeValue.trim())) t.nodeValue = MASK;
    }
  }

  var listeners = [];
  function onChange(fn) {
    listeners.push(fn);
    if (isTeacher) fn(true);
  }

  function apply(on) {
    isTeacher = !!on;
    listeners.forEach(function (fn) { try { fn(isTeacher); } catch (e) {} });
    var html = document.documentElement;
    var g = document.getElementById('teacher-privacy-guard');
    if (isTeacher) {
      html.setAttribute('data-teacher-privacy', 'on');
      safeSet('userLevelCache', 'teacher');
      scrub(document);
      if (!observer && document.body) {
        observer = new MutationObserver(function (muts) {
          if (!isTeacher) return;
          observer.disconnect();
          try {
            muts.forEach(function (m) {
              if (m.addedNodes) {
                Array.prototype.forEach.call(m.addedNodes, function (n) {
                  if (n.nodeType === 1) scrub(n);
                });
              }
              if (m.type === 'characterData') scrub(document);
            });
            scrub(document);
          } finally {
            observer.observe(document.body, { childList: true, subtree: true, characterData: true });
          }
        });
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      }
      if (g) g.remove();
    } else {
      html.removeAttribute('data-teacher-privacy');
      if (g) g.remove();
      if (observer) { observer.disconnect(); observer = null; }
    }
  }

  window.__teacherPrivacy = {
    isTeacher: function () { return isTeacher; },
    apply: apply,
    onChange: onChange,
    level: function () { return level; }
  };

  if (isTeacher) document.documentElement.setAttribute('data-teacher-privacy', 'on');

  function init() {
    if (isTeacher) apply(true);
    if (token) {
      // 服务端二次确认身份，避免使用过期/伪造的缓存
      fetch(GET_USER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': ANON_KEY,
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({})
      }).then(function (r) { return r.json(); }).then(function (d) {
        if (d && d.ok && d.level) {
          level = d.level;
          safeSet('userLevelCache', d.level);
          apply(d.level === 'teacher');
        }
      }).catch(function () {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
