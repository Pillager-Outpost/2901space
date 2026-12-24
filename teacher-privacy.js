/* 教师端隐私保护：
 * - 看不见其他用户（学生）的登录用户名，但可以看见其真实姓名
 * - 可以看见自己的用户名和真实姓名
 */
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

  function parseComposite(s) {
    var m = /^(.*)_0(.*)0_$/.exec(s || '');
    return m ? { login: m[1], real: m[2] } : { login: s || '', real: '' };
  }
  function isComposite(s) {
    return /^.{1,32}_0.{1,32}0_$/.test(String(s || ''));
  }

  var token = safeGet('token') || '';
  var level = tokenLevel(token) || safeGet('userLevelCache') || '';
  var isTeacher = level === 'teacher';
  var observer = null;

  function selfComposite() {
    return safeGet('username') || '';
  }
  function selfParsed() {
    return parseComposite(selfComposite());
  }

  /* 判断 username（拼接主键）是否就是当前登录者自己 */
  function isSelf(username) {
    var self = selfComposite();
    if (!self || !username) return false;
    if (username === self) return true;
    if (isComposite(username)) {
      var a = parseComposite(self);
      var b = parseComposite(username);
      return !!(a.login && a.real && a.login === b.login && a.real === b.real);
    }
    return false;
  }

  function setText(node, text) {
    if (node && node.textContent !== text) node.textContent = text;
  }

  function extractReal(displayName) {
    if (!displayName) return '';
    var d = String(displayName).trim();
    if (isComposite(d)) return parseComposite(d).real;
    var m = /^(.+?)[（(]([^（）()]+)[）)]$/.exec(d);
    if (m) return m[2];
    return d;
  }

  /* 统一的展示名格式化：
   * - 非教师：保持原样（登录名（真实姓名））
   * - 教师看自己：用户名（真实姓名）
   * - 教师看别人：仅真实姓名（没有真实姓名时显示（已隐藏））
   */
  function formatName(username, displayNameFallback) {
    var u = username || '';
    var c = parseComposite(u);
    var fallback = displayNameFallback || '';
    var normal = fallback || (c.login && c.real ? c.login + '（' + c.real + '）' : (c.login || u || '未知用户'));

    if (!isTeacher) return normal;

    var me = selfParsed();
    var selfMatch = false;
    if (u && isSelf(u)) selfMatch = true;
    if (!selfMatch && !u && fallback && me.real) {
      var fbReal = extractReal(fallback);
      if (fbReal && fbReal === me.real) selfMatch = true;
    }
    if (selfMatch) {
      if (me.login && me.real) return me.login + '（' + me.real + '）';
      return fallback || (c.login && c.real ? c.login + '（' + c.real + '）' : (me.login || u || '未知用户'));
    }

    var real = '';
    if (c.real) real = c.real;
    else if (fallback) real = extractReal(fallback);
    if (!real || real === '（已隐藏）') return '（已隐藏）';
    return real;
  }

  /* 把一段“登录名（真实姓名）”或拼接主键文本转为当前视角下的展示名 */
  function convertDisplayText(raw) {
    var text = String(raw == null ? '' : raw);
    var trimmed = text.trim();
    if (!trimmed) return text;
    if (isComposite(trimmed)) {
      var formatted = formatName(trimmed);
      return text.replace(trimmed, formatted);
    }
    var m = /^(.+?)[（(]([^（）()]+)[）)]$/.exec(trimmed);
    if (m) {
      var me = selfParsed();
      if (me.login && me.real && m[1] === me.login && m[2] === me.real) return text;
      return text.replace(trimmed, m[2]);
    }
    return text;
  }

  function scrubElement(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.classList.contains('notice-author')) {
      // 保留装饰圆点与 ADMIN 徽章，只处理文本节点
      Array.prototype.slice.call(el.childNodes).forEach(function (cn) {
        if (cn.nodeType === 3 && cn.nodeValue && cn.nodeValue.trim()) {
          cn.nodeValue = convertDisplayText(cn.nodeValue);
        }
      });
    } else if (el.classList.contains('student-name')) {
      var txt = (el.textContent || '').trim();
      var next = convertDisplayText(txt);
      if (next !== el.textContent) setText(el, next);
    }
  }

  function scrub(root) {
    if (!isTeacher) return;
    var scope = root || document;
    if (scope === document && !document.body) return;

    if (scope.nodeType === 1 && (scope.classList.contains('notice-author') || scope.classList.contains('student-name'))) {
      scrubElement(scope);
    }
    var els = scope.querySelectorAll ? scope.querySelectorAll('.notice-author, .student-name') : [];
    Array.prototype.forEach.call(els, scrubElement);

    // 兜底：文本节点中直接出现的拼接主键，教师视角下转为真实姓名（自己保留用户名+姓名）
    var tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, null);
    var t;
    while ((t = tw.nextNode())) {
      if (!t.nodeValue) continue;
      if (t.parentElement && /^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(t.parentElement.tagName)) continue;
      if (isComposite(t.nodeValue.trim())) t.nodeValue = convertDisplayText(t.nodeValue);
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
    } else {
      html.removeAttribute('data-teacher-privacy');
      if (observer) { observer.disconnect(); observer = null; }
    }
  }

  window.__teacherPrivacy = {
    isTeacher: function () { return isTeacher; },
    apply: apply,
    onChange: onChange,
    level: function () { return level; },
    formatName: formatName,
    isSelf: isSelf,
    parseComposite: parseComposite
  };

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
